import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { promisify } from "node:util";
import { AsyncQueue, GuildQueueEvent, Player } from "discord-player";
import { Client, GatewayIntentBits } from "discord.js";
import interactionCreate from "../src/events/interactionCreate.js";
import { registerPlayerEvents } from "../src/music/player-events.js";
import logger from "../src/utils/logger.js";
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
const { beforeYouTubeDeadline, YouTubeRequestTimeoutError } = await import("../src/music/youtube-playback.js");
const { default: playCommand } = await import("../src/commands/play.js");
const { runWithRequestContext } = await import("../src/utils/request-context.js");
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
    runWithRequestContext(
      { deadline: performance.now() + 100 },
      () => getYtDlpInfo("example", [])
    ),
    YouTubeExtractionTimeoutError
  );
  assert.deepEqual(await exit, [null, "SIGKILL"]);
  runExtractor = () => assert.fail("An expired deadline must prevent a subprocess from starting.");
  await assert.rejects(
    runWithRequestContext(
      { deadline: performance.now() },
      () => getYtDlpInfo("example", [])
    ),
    YouTubeExtractionTimeoutError
  );
});

test("cancelling playback kills active extraction and preserves the cancellation reason", async () => {
  const controller = new AbortController();
  const reason = new CommandError("Playback cancelled.");
  let exit;
  runExtractor = (_file, _args, options, callback) => {
    const child = execFile(process.execPath, ["-e", "setTimeout(() => process.exit(2), 1000)"], options, callback);
    exit = new Promise((resolve) => child.once("exit", (...result) => resolve(result)));
  };

  const extraction = runWithRequestContext(
    { signal: controller.signal },
    () => getYtDlpInfo("example", [])
  );
  controller.abort(reason);
  await assert.rejects(extraction, (error) => error === reason);
  assert.deepEqual(await exit, [null, "SIGTERM"]);
  runExtractor = () => assert.fail("A cancelled request must prevent a subprocess from starting.");
  await assert.rejects(
    runWithRequestContext(
      { signal: controller.signal },
      () => getYtDlpInfo("example", [])
    ),
    (error) => error === reason
  );
});

const PLAYLIST_URL = "https://www.youtube.com/playlist?list=example";
const VIDEO_URL = "https://www.youtube.com/watch?v=abcdefghijk";
const playlistVideo = (index) => `https://youtu.be/abcdefghij${index}`;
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

const OPTION_ERROR = "Provide exactly one option: song, url, or playlist.";
const INVALID_YOUTUBE_URL = "Invalid YouTube URL.";

for (const [name, options, message] of [
  ["no options", {}, OPTION_ERROR],
  ["song and url", { song: "Example song", url: VIDEO_URL }, OPTION_ERROR],
  ["song and playlist", { song: "Example song", playlist: PLAYLIST_URL }, OPTION_ERROR],
  ["url and playlist", { url: VIDEO_URL, playlist: PLAYLIST_URL }, OPTION_ERROR],
  ["all options", { song: "Example song", url: VIDEO_URL, playlist: PLAYLIST_URL }, OPTION_ERROR],
  ["an empty url alongside a song", { song: "Example song", url: "" }, OPTION_ERROR],
  ["an unrelated path", { url: "https://youtube.com/other?v=abcdefghijk" }, INVALID_YOUTUBE_URL],
  ["an invalid url", { url: "invalid" }, INVALID_YOUTUBE_URL],
  ["a non-web video link", { url: "ftp://www.youtube.com/watch?v=abcdefghijk" }, INVALID_YOUTUBE_URL],
  ["an invalid playlist", { playlist: VIDEO_URL }, INVALID_YOUTUBE_URL],
  ["a blank playlist ID", { playlist: "https://www.youtube.com/playlist?list=%20" }, INVALID_YOUTUBE_URL],
  ["a blank song", { song: "   " }, "Enter a song title to search for."],
  ["a link as a song", { song: VIDEO_URL }, "Enter a song title. Use the url or playlist option for YouTube links."],
]) {
  test(`/play rejects ${name} before loading extractors and awaits the error reply`, async (t) => {
    const { player, queue, interaction } = setupPlay(t);
    t.mock.method(player, "play", async () => assert.fail("Invalid options must stop playback."));
    const reply = Promise.withResolvers();
    interaction.client = { commands: new Map([["play", { default: playCommand }]]) };
    interaction.commandName = "play";
    interaction.isChatInputCommand = () => true;
    interaction.options.getString = (key) => options[key] ?? null;
    interaction.deferReply.mock.mockImplementation(async () => { interaction.deferred = true; });
    interaction.editReply.mock.mockImplementation(() => reply.promise);

    let finished = false;
    const execution = player.context.provide({ guild: interaction.guild }, () =>
      interactionCreate(interaction)
    ).then(() => { finished = true; });
    try {
      await nextTurn();
      assert.equal(interaction.deferReply.mock.callCount(), 1);
      assert.equal(player.extractors.loadMulti.mock.callCount(), 0);
      assert.equal(player.play.mock.callCount(), 0);
      assert.equal(player.search.mock.callCount(), 0);
      assert.equal(queue.addTrack.mock.callCount(), 0);
      assert.deepEqual(interaction.editReply.mock.calls.map(({ arguments: args }) => args), [[message]]);
      assert.equal(finished, false);
    } finally {
      reply.resolve();
      await execution;
    }
  });
}

test("/play reports missing options before checking voice access", async (t) => {
  const { interaction, execute } = setupPlay(t);
  interaction.member.voice.channel = null;
  await assert.rejects(execute(), { constructor: CommandError, message: OPTION_ERROR });
  assert.equal(interaction.deferReply.mock.callCount(), 1);
});

function assertNoCookieOptions(args) {
  assert.ok(args.includes("--ignore-config"));
  assert.equal(args[args.indexOf("--js-runtimes") + 1], `node:${process.execPath}`);
  for (const arg of args) {
    assert.doesNotMatch(arg, /^--cookies(?:-from-browser)?(?:=|$)/);
  }
}

test("/play reports extraction failure once with safe identifiers", async (t) => {
  const { player, interaction } = setupPlay(t, "url", VIDEO_URL);
  const log = t.mock.method(logger, "error", () => {});
  const failure = Object.assign(new Error("private URL"), { code: 1, stderr: "private output" });
  runExtractor = (_file, _args, _options, callback) => callback(failure);
  interaction.id = "123";
  interaction.guild.id = "456";
  interaction.client = { commands: new Map([["play", { default: playCommand }]]) };
  interaction.commandName = "play";
  interaction.isChatInputCommand = () => true;
  interaction.deferred = true;
  await player.context.provide({ guild: interaction.guild }, () => interactionCreate(interaction));
  assert.equal(log.mock.callCount(), 1);
  const [fields] = log.mock.calls[0].arguments;
  assert.equal(fields.event, "interaction.completed");
  assert.equal(fields.commandName, "play");
  assert.equal(fields.errorCode, "UNEXPECTED_ERROR");
  assert.equal(fields.guildId, "456");
  assert.equal(fields.interactionId, "123");
  assert.equal(fields.exitCode, 1);
  assert.doesNotMatch(JSON.stringify(log.mock.calls[0].arguments), /private/);
  assert.equal(interaction.editReply.mock.callCount(), 1);
});

test("/play logs playlist extraction timeout once and preserves the timeout reply", async (t) => {
  const { player, interaction } = setupPlay(t, "playlist", PLAYLIST_URL);
  const warn = t.mock.method(logger, "warn", () => {});
  runExtractor = (_file, _args, _options, callback) => callback(Object.assign(new Error("private"), {
    code: null, killed: true, signal: "SIGKILL",
  }));
  interaction.client = { commands: new Map([["play", { default: playCommand }]]) };
  interaction.commandName = "play";
  interaction.isChatInputCommand = () => true;
  interaction.deferred = true;

  await player.context.provide({ guild: interaction.guild }, () => interactionCreate(interaction));

  assert.equal(warn.mock.callCount(), 1);
  assert.equal(warn.mock.calls[0].arguments[0].errorCode, "ETIMEDOUT");
  assert.deepEqual(interaction.editReply.mock.calls[0].arguments, ["Playlist extraction timed out. Please try again."]);
});

test("/play passes the validated video link to yt-dlp without cookie options", async (t) => {
  const video = "https://youtu.be/abcdefghijk";
  const { interaction, execute } = setupPlay(t, "url", `  ${video}  `);
  runExtractor = (_file, args, _options, callback) => {
    assert.equal(args.at(-1), video);
    assert.ok(args.includes("--no-playlist"));
    assertNoCookieOptions(args);
    callback(null, JSON.stringify({ ...JSON.parse(VIDEO_JSON), duration: 65 }), "");
  };

  await execute();
  verifyReply(interaction, "Duration: 1:05");
});

test("/play awaits deferral before loading extractors for a song search", async (t) => {
  const { player, interaction, execute } = setupPlay(t, "song", " Example song ");
  const acknowledgment = Promise.withResolvers();
  interaction.deferReply.mock.mockImplementation(() => acknowledgment.promise);
  player.search.mock.mockImplementation(async () => ({
    isEmpty: () => false,
    tracks: [{ title: "Example song", url: STREAM_URL, duration: "0:30" }],
  }));

  const execution = execute();
  try {
    await nextTurn();
    assert.equal(interaction.deferReply.mock.callCount(), 1);
    assert.equal(player.extractors.loadMulti.mock.callCount(), 0);
  } finally {
    acknowledgment.resolve();
    await execution;
  }
  assert.equal(player.extractors.loadMulti.mock.callCount(), 1);
  assert.equal(player.search.mock.callCount(), 1);
  assert.equal(player.search.mock.calls[0].arguments[0], "Example song");
  verifyReply(interaction, "Duration: 0:30");
});

test("playlist continues after a subprocess timeout and reports partial results at the deadline", async (t) => {
  const { player, queue, interaction } = setupPlay(t, "playlist", PLAYLIST_URL);
  const warn = t.mock.method(logger, "warn", () => {});
  const info = t.mock.method(logger, "info", () => {});
  interaction.client = { commands: new Map([["play", { default: playCommand }]]) };
  interaction.commandName = "play";
  interaction.isChatInputCommand = () => true;
  interaction.deferReply.mock.mockImplementation(async () => { interaction.deferred = true; });
  interaction.editReply.mock.mockImplementation(async () => { interaction.replied = true; });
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
        entries: [playlistVideo(0), playlistVideo(1), playlistVideo(2), playlistVideo(3)].map((url) => ({ url })),
      }), "");
      return;
    }
    if (url === playlistVideo(0)) {
      now = 55_000;
      callback(timeoutError, "", "");
      return;
    }
    if (url === playlistVideo(1)) {
      now = 59_000;
      callback(null, VIDEO_JSON, "");
      return;
    }
    now = 60_000;
    callback(timeoutError, "", "");
  };

  await player.context.provide({ guild: interaction.guild }, () => interactionCreate(interaction));

  assert.deepEqual(requested, [PLAYLIST_URL, playlistVideo(0), playlistVideo(1), playlistVideo(2)]);
  assert.deepEqual(timeouts, [15_000, 15_000, 5_000, 1_000]);
  assert.deepEqual(queue.addTrack.mock.calls.map(({ arguments: args }) => args), [[{ url: STREAM_URL }]]);
  verifyReply(interaction, "Count: 1 (1 failed, 2 skipped due to timeout)");
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(info.mock.callCount(), 1);
  assert.equal(info.mock.calls[0].arguments[0].replyOutcome, "completed");
});

test("a playlist queues audio-only and combined fallbacks and counts unplayable entries", async (t) => {
  const { player, queue, interaction, execute } = setupPlay(t, "playlist", PLAYLIST_URL);
  const audioUrl = "https://example.com/audio-only";
  const combinedUrl = "https://example.com/combined";
  const videos = new Map([
    [PLAYLIST_URL, {
      title: "Mixed formats",
      entries: [null, {}, ...[4, 5, 6].map((index) => ({ url: playlistVideo(index) }))],
    }],
    [playlistVideo(4), {
      formats: [{ url: audioUrl, acodec: "mp4a.40.2", vcodec: "none" }],
    }],
    [playlistVideo(5), {
      formats: [{ url: combinedUrl, acodec: "mp4a.40.2", vcodec: "avc1" }],
    }],
    [playlistVideo(6), {
      formats: [{ url: STREAM_URL, acodec: "none", vcodec: "avc1" }],
    }],
  ]);
  const extractionCalls = [];
  runExtractor = (_file, args, _options, callback) => {
    extractionCalls.push(args);
    const video = videos.get(args.at(-1));
    assert.ok(video);
    callback(null, JSON.stringify({ title: "Example video", duration: 30, ...video }), "");
  };

  await execute();

  // A failed playlist entry is recoverable, so check every invocation after the command returns.
  assert.equal(extractionCalls.length, videos.size);
  extractionCalls.forEach(assertNoCookieOptions);
  assert.deepEqual(player.search.mock.calls.map(({ arguments: args }) => args), [[audioUrl], [combinedUrl]]);
  const queuedUrls = queue.addTrack.mock.calls.map(({ arguments: [track] }) => track.url);
  assert.deepEqual(queuedUrls, [audioUrl, combinedUrl]);
  verifyReply(interaction, "Count: 2 (3 failed)");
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
  const { player, queue, interaction, execute } = setupPlay(t, "url", VIDEO_URL);
  const log = t.mock.method(logger, "error", () => {});
  registerPlayerEvents(player);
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
  const [track] = queue.addTrack.mock.calls[0].arguments;
  player.events.emit(GuildQueueEvent.PlayerError, queue, new Error("private"), track);
  expireDeadline();
  await command;
  assert.equal(queue.addTrack.mock.callCount(), 1);
  verifyReply(interaction, "Duration: 0:30 (playback startup timed out)");
  playback.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(queue.tasksQueue.size, 0);
  assert.equal(queue.addTrack.mock.callCount(), 1);
  assert.equal(interaction.editReply.mock.callCount(), 1);
  assert.equal(log.mock.callCount(), 1);
  assert.equal(log.mock.calls[0].arguments[0].operation, "Player stream");
});

test("a playback operation that fails after its deadline reports one background error", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  const expireDeadline = controlDeadline(t);
  const operation = Promise.withResolvers();
  const timedOut = assert.rejects(beforeYouTubeDeadline(60_000, () => operation.promise), YouTubeRequestTimeoutError);
  expireDeadline();
  await timedOut;
  operation.reject(Object.assign(new Error("private"), { code: "EACCES" }));
  await nextTurn();

  assert.equal(log.mock.callCount(), 1);
  const [record] = log.mock.calls[0].arguments;
  assert.equal(record.operation, "Late YouTube playback");
  assert.equal(record.code, "EACCES");
  assert.doesNotMatch(JSON.stringify(record), /private/);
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

test("song search cannot enqueue after the bot joins another channel", async (t) => {
  const { player, queue, interaction, execute } = setupPlay(t, "song", "Example");
  player.search.mock.mockImplementation(async () => {
    interaction.guild.members.me.voice = { channelId: "other" };
    return { isEmpty: () => false, tracks: [{ title: "Example" }] };
  });
  await assert.rejects(execute(), /different voice channel/);
  assert.equal(queue.addTrack.mock.callCount(), 0);
  assert.equal(queue.tasksQueue.entries.length, 0);
});

test("pause reports idle and failed state changes", async (t) => {
  const { default: pause } = await import("../src/commands/pause.js");
  const { player, queue, interaction } = setupPlay(t, "song", "Example");
  interaction.guild.members.me.voice = { channelId: queue.channel.id };
  interaction.reply = (message) => message;
  queue.node.isPaused = () => false;
  queue.node.pause = () => false;
  queue.node.resume = () => false;
  const run = () => player.context.provide({ guild: interaction.guild }, () => pause.execute({ interaction }));
  t.mock.method(player.queues, "get", () => queue);
  assert.match(await run(), /No song/);
  queue.currentTrack = { title: "Track" };
  assert.match(await run(), /Could not/);
  queue.node.isPaused = () => true;
  assert.match(await run(), /Could not/);
});

test("an authorized exit cancels a pending search but allows a fresh request", async (t) => {
  const { default: exit } = await import("../src/commands/exit.js");
  const { player, queue, interaction, execute } = setupPlay(t, "song", "Example");
  const pending = Promise.withResolvers();
  const result = { isEmpty: () => false, tracks: [{ title: "Song", url: STREAM_URL, duration: "0:30" }] };
  player.search.mock.mockImplementation(() => pending.promise);
  const command = execute();
  await nextTurn();
  assert.equal(player.search.mock.callCount(), 1);
  interaction.guild.members.me.voice = { channelId: queue.channel.id };
  interaction.reply = t.mock.fn();
  queue.clear = t.mock.fn();
  queue.delete = () => {
    player.queues.resolve.mock.mockImplementation(() => null);
    interaction.guild.members.me.voice.channelId = null;
  };
  t.mock.method(player.nodes, "create", () => queue);
  await player.context.provide({ guild: interaction.guild }, () => exit.execute({ interaction }));
  pending.resolve(result);
  await assert.rejects(command, /cancelled/);
  assert.equal(player.nodes.create.mock.callCount(), 0);
  assert.equal(queue.addTrack.mock.callCount(), 0);
  player.queues.resolve.mock.mockImplementation(() => queue);
  await execute();
  assert.equal(queue.addTrack.mock.callCount(), 1);
});

test("exit isolates guilds and requires shared voice access", async (t) => {
  const { default: exit } = await import("../src/commands/exit.js");
  const { playbackSignal } = await import("../src/music/playback-session.js");
  const { player, queue, interaction } = setupPlay(t, "url", VIDEO_URL);
  const session = playbackSignal(interaction.guild);
  const otherSession = playbackSignal({});
  interaction.guild.members.me.voice = { channelId: "other" };
  interaction.reply = t.mock.fn();
  queue.clear = t.mock.fn();
  queue.delete = t.mock.fn();
  const leave = () => player.context.provide({ guild: interaction.guild }, () => exit.execute({ interaction }));
  await assert.rejects(leave(), /my voice channel/);
  assert.equal(session.aborted, false);
  interaction.guild.members.me.voice.channelId = queue.channel.id;
  await leave();
  assert.equal(session.aborted, true);
  assert.equal(otherSession.aborted, false);
});
