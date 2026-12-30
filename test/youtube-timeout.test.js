import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import { promisify } from "node:util";
import { AsyncQueue, Player } from "discord-player";
import { Client, GatewayIntentBits } from "discord.js";
import { CommandError } from "../src/utils/buildError.js";

const execFile = childProcess.execFile;
let runExtractor;
// Preserve execFile's promisified stdout shape while routing calls to the fixture.
function mockExecFile(...args) {
  return runExtractor(...args);
}
mockExecFile[promisify.custom] = (...args) => new Promise((resolve, reject) => {
  mockExecFile(...args, (error, stdout) => {
    if (error) reject(error);
    else resolve({ stdout });
  });
});
childProcess.execFile = mockExecFile;
syncBuiltinESMExports();
const { getYtDlpInfo, YouTubeExtractionTimeoutError } = await import("../src/music/youtube.js");
const { YouTubeRequestTimeoutError } = await import("../src/music/youtube-playback.js");
const { default: playCommand } = await import("../src/commands/play.js");
childProcess.execFile = execFile;
syncBuiltinESMExports();

test("extraction returns JSON and preserves ordinary process failures", async () => {
  runExtractor = (_file, _args, _options, callback) => callback(null, '{"title":"Example"}', "");
  assert.deepEqual(await getYtDlpInfo("example", []), { title: "Example" });

  const failure = Object.assign(new Error("Extraction failed"), { code: 1 });
  runExtractor = (_file, _args, _options, callback) => callback(failure, "", "");
  await assert.rejects(getYtDlpInfo("example", []), (error) => error === failure);
});

test("the remaining deadline terminates a stalled subprocess", async () => {
  let exit;
  runExtractor = (_file, _args, options, callback) => {
    // The fixture must exit on its own if subprocess timeouts regress.
    const child = execFile(process.execPath, ["-e", "setTimeout(() => process.exit(2), 1000)"], options, callback);
    exit = new Promise((resolve) => child.once("exit", (...result) => resolve(result)));
  };

  await assert.rejects(
    getYtDlpInfo("example", [], performance.now() + 100),
    YouTubeExtractionTimeoutError
  );
  assert.deepEqual(await exit, [null, "SIGKILL"]);
  runExtractor = () => assert.fail("An expired deadline must prevent a subprocess from starting.");
  await assert.rejects(getYtDlpInfo("example", [], performance.now()), YouTubeExtractionTimeoutError);
});

const PLAYLIST_URL = "https://www.youtube.com/playlist?list=example";
const VIDEO_URL = "https://www.youtube.com/watch?v=abcdefghijk";
const STREAM_URL = "https://example.com/audio";
const VIDEO_JSON = JSON.stringify({
  title: "Example video",
  duration: 30,
  formats: [{ acodec: "opus", vcodec: "none", url: STREAM_URL }],
});

function setupPlay(t, option, url) {
  const client = new Client({ intents: [GatewayIntentBits.GuildVoiceStates] });
  const player = new Player(client, { lagMonitor: 0, queryCache: null, overrideFallbackContext: false });
  t.after(() => player.destroy());
  t.mock.method(player.extractors, "loadMulti", async () => {});
  t.mock.method(player, "search", async (streamUrl) => ({
    isEmpty: () => false,
    tracks: [{ url: streamUrl }],
  }));
  const voice = { id: "voice", permissionsFor: () => ({ has: () => true }) };
  const queue = {
    channel: voice,
    metadata: { customMetadata: new Map() },
    tasksQueue: new AsyncQueue(),
    addTrack: t.mock.fn(),
    isPlaying: () => true,
    node: { play: t.mock.fn() },
  };
  t.mock.method(player.queues, "resolve", () => queue);
  const guild = { members: { me: {} } };
  const interaction = {
    guild,
    member: { voice: { channel: voice } },
    options: { getString: (name) => name === option ? url : null },
    deferReply: t.mock.fn(),
    editReply: t.mock.fn(),
  };
  runExtractor = (_file, _args, _options, callback) => callback(null, VIDEO_JSON, "");
  return {
    player,
    queue,
    interaction,
    execute: () => player.context.provide({ guild }, () => playCommand.execute({ interaction })),
  };
}

function controlDeadline(t) {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return () => {
    now = 60_000;
    t.mock.timers.tick(now);
  };
}

function verifyReply(interaction, footer) {
  assert.equal(interaction.editReply.mock.callCount(), 1);
  const [{ embeds }] = interaction.editReply.mock.calls[0].arguments;
  assert.equal(embeds[0].toJSON().footer.text, footer);
}

test("playlist continues after a subprocess timeout and reports partial results at the deadline", async (t) => {
  const { player, queue, interaction, execute } = setupPlay(t, "playlist", PLAYLIST_URL);
  const log = t.mock.method(console, "error", () => {});
  let now = 0;
  t.mock.method(performance, "now", () => now);
  player.extractors.loadMulti.mock.mockImplementation(async () => { now = 39_000; });
  const timeouts = [];
  const requested = [];
  const timeoutError = Object.assign(new Error("Timed out"), {
    code: null, killed: true, signal: "SIGKILL",
  });
  runExtractor = (_file, args, { timeout }, callback) => {
    const url = args.at(-1);
    requested.push(url);
    timeouts.push(timeout);
    if (args.includes("--flat-playlist")) {
      now = 40_000;
      callback(null, JSON.stringify({
        title: "Example playlist",
        entries: ["first", "second", "third", "fourth"].map((url) => ({ url })),
      }), "");
      return;
    }
    if (url === "first") {
      now = 55_000;
      callback(timeoutError, "", "");
      return;
    }
    if (url === "second") {
      now = 59_000;
      callback(null, VIDEO_JSON, "");
      return;
    }
    now = 60_000;
    callback(timeoutError, "", "");
  };

  await execute();

  assert.deepEqual(requested, [PLAYLIST_URL, "first", "second", "third"]);
  assert.deepEqual(timeouts, [15_000, 15_000, 5_000, 1_000]);
  assert.deepEqual(queue.addTrack.mock.calls.map(({ arguments: args }) => args), [[{ url: STREAM_URL }]]);
  assert.equal(log.mock.callCount(), 1);
  verifyReply(interaction, "Count: 1 (1 failed, 2 skipped due to timeout)");
});

test("a playlist queues audio-only and combined fallbacks and counts unplayable entries", async (t) => {
  const { player, queue, interaction, execute } = setupPlay(t, "playlist", PLAYLIST_URL);
  const log = t.mock.method(console, "error", () => {});
  const audioUrl = "https://example.com/audio-only";
  const combinedUrl = "https://example.com/combined";
  const videos = new Map([
    [PLAYLIST_URL, {
      title: "Mixed formats",
      entries: ["audio-only", "combined", "video-only"].map((url) => ({ url })),
    }],
    ["audio-only", {
      formats: [{ url: audioUrl, acodec: "mp4a.40.2", vcodec: "none" }],
    }],
    ["combined", {
      formats: [{ url: combinedUrl, acodec: "mp4a.40.2", vcodec: "avc1" }],
    }],
    ["video-only", {
      formats: [{ url: STREAM_URL, acodec: "none", vcodec: "avc1" }],
    }],
  ]);
  runExtractor = (_file, args, _options, callback) => {
    const video = videos.get(args.at(-1));
    assert.ok(video);
    callback(null, JSON.stringify({ title: "Example video", duration: 30, ...video }), "");
  };

  await execute();

  assert.deepEqual(player.search.mock.calls.map(({ arguments: args }) => args), [[audioUrl], [combinedUrl]]);
  const queuedUrls = queue.addTrack.mock.calls.map(({ arguments: [track] }) => track.url);
  assert.deepEqual(queuedUrls, [audioUrl, combinedUrl]);
  assert.equal(log.mock.callCount(), 1);
  verifyReply(interaction, "Count: 2 (1 failed)");
});

test("a single video without playable formats returns the existing command error", async (t) => {
  const { player, queue, execute } = setupPlay(t, "url", VIDEO_URL);
  runExtractor = (_file, _args, _options, callback) => callback(null, '{"formats":{}}', "");

  await assert.rejects(execute(), {
    constructor: CommandError,
    message: "No audio stream found for this URL.",
  });
  assert.equal(player.search.mock.callCount(), 0);
  assert.equal(queue.addTrack.mock.callCount(), 0);
});

test("a stalled extractor load times out before any subprocess starts", { timeout: 2_000 }, async (t) => {
  const { player, queue, execute } = setupPlay(t, "url", VIDEO_URL);
  const expireDeadline = controlDeadline(t);
  const loadStarted = Promise.withResolvers();
  const load = Promise.withResolvers();
  player.extractors.loadMulti.mock.mockImplementation(() => {
    loadStarted.resolve();
    return load.promise;
  });
  let extractions = 0;
  runExtractor = (_file, _args, _options, callback) => {
    extractions++;
    callback(null, VIDEO_JSON, "");
  };

  const command = assert.rejects(execute(), YouTubeRequestTimeoutError);
  await loadStarted.promise;
  expireDeadline();
  await command;
  load.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(extractions, 0);
  assert.equal(queue.addTrack.mock.callCount(), 0);
});

test("a voice connection completing after the deadline cannot queue the track", { timeout: 2_000 }, async (t) => {
  const { queue, execute } = setupPlay(t, "url", VIDEO_URL);
  const expireDeadline = controlDeadline(t);
  const connectStarted = Promise.withResolvers();
  const connection = Promise.withResolvers();
  queue.channel = null;
  queue.connect = t.mock.fn(() => {
    connectStarted.resolve();
    return connection.promise;
  });

  const command = assert.rejects(execute(), YouTubeRequestTimeoutError);
  await connectStarted.promise;
  expireDeadline();
  await command;
  assert.equal(queue.tasksQueue.size, 1);
  connection.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(queue.tasksQueue.size, 0);
  assert.equal(queue.addTrack.mock.callCount(), 0);
  assert.equal(queue.metadata.customMetadata.size, 0);
});

test("a timed-out queue waiter leaves the active lock intact", { timeout: 2_000 }, async (t) => {
  const { queue, execute } = setupPlay(t, "url", VIDEO_URL);
  const expireDeadline = controlDeadline(t);
  const active = queue.tasksQueue.acquire();
  await active.getTask();
  const waiting = Promise.withResolvers();
  const acquire = queue.tasksQueue.acquire.bind(queue.tasksQueue);
  t.mock.method(queue.tasksQueue, "acquire", (options) => {
    const entry = acquire(options);
    waiting.resolve();
    return entry;
  });

  const command = assert.rejects(execute(), YouTubeRequestTimeoutError);
  await waiting.promise;
  expireDeadline();
  await command;
  assert.deepEqual(queue.tasksQueue.entries, [active]);
  queue.tasksQueue.release();
  assert.equal(queue.tasksQueue.size, 0);
  assert.equal(queue.addTrack.mock.callCount(), 0);
});

test("stalled playback startup reports the track already queued", { timeout: 2_000 }, async (t) => {
  const { queue, interaction, execute } = setupPlay(t, "url", VIDEO_URL);
  const expireDeadline = controlDeadline(t);
  const playbackStarted = Promise.withResolvers();
  const playback = Promise.withResolvers();
  queue.isPlaying = () => false;
  queue.node.play.mock.mockImplementation(() => {
    playbackStarted.resolve();
    return playback.promise;
  });

  const command = execute();
  await playbackStarted.promise;
  expireDeadline();
  await command;
  assert.equal(queue.addTrack.mock.callCount(), 1);
  verifyReply(interaction, "Duration: 0:30 (playback startup timed out)");
  playback.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(queue.tasksQueue.size, 0);
  assert.equal(queue.addTrack.mock.callCount(), 1);
  assert.equal(interaction.editReply.mock.callCount(), 1);
});

test("a failed queue add clears pending metadata and preserves the error", async (t) => {
  const { queue, execute } = setupPlay(t, "url", VIDEO_URL);
  const failure = new Error("Queue is full");
  queue.addTrack.mock.mockImplementation(() => {
    assert.equal(queue.metadata.customMetadata.get(STREAM_URL).title, "Example video");
    throw failure;
  });
  await assert.rejects(execute(), (error) => error === failure);
  assert.equal(queue.metadata.customMetadata.size, 0);
  assert.equal(queue.tasksQueue.size, 0);
});

test("a queue connected to another channel rejects the track before voice state updates", async (t) => {
  const { queue, execute } = setupPlay(t, "url", VIDEO_URL);
  queue.channel = { id: "other-voice" };
  await assert.rejects(execute(), { message: "I am already playing in a different voice channel!" });
  assert.equal(queue.addTrack.mock.callCount(), 0);
  assert.equal(queue.tasksQueue.size, 0);
});
