import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { promisify } from "node:util";
import { GuildQueueEvent } from "discord-player";
import interactionCreate from "../src/events/interactionCreate.js";
import { registerPlayerEvents } from "../src/music/player-events.js";
import { createShutdown } from "../src/shutdown.js";
import { CommandError } from "../src/utils/buildError.js";
import { handleLoginError } from "../src/utils/errorHandler.js";
import logger from "../src/utils/logger.js";

// Isolate Pino's startup configuration from the test runner and the developer's environment.
async function records(level) {
  const url = new URL("../src/utils/logger.js", import.meta.url);
  const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", `
    import logger from "${url.href}";
    logger.debug("debug");
    logger.info({
      token: "private", TOKEN: "private", interaction: { token: "private" },
      req: { headers: { authorization: "private" } }, webhook: { token: "private" },
      credentials: { access_token: "private" }, media: { api_key: "private" }
    }, "ready");
    logger.warn("warning");
  `], { env: { LOG_LEVEL: level } });
  assert.doesNotMatch(stdout, /private/);
  return stdout.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

test("Pino redacts credentials and filters JSON output by level", async () => {
  const defaults = await records();
  assert.deepEqual(defaults.map((record) => record.level), ["info", "warn"]);
  assert.equal(defaults[0].req.headers.authorization, "[REDACTED]");
  assert.equal(defaults[0].interaction.token, "[REDACTED]");
  assert.deepEqual((await records("warn")).map((record) => record.level), ["warn"]);
  assert.equal((await records("debug"))[0].level, "debug");
  assert.deepEqual(await records("silent"), []);
  assert.deepEqual((await records("private")).map((record) => record.level), ["warn", "info", "warn"]);
});

function capture(t) {
  const logs = [];
  for (const level of ["debug", "info", "warn", "error", "fatal"]) {
    t.mock.method(logger, level, (...args) => logs.push({ level, args }));
  }
  return logs;
}

function mockInteraction(execute) {
  return {
    id: "456",
    guildId: "123",
    commandName: "play",
    isChatInputCommand: () => true,
    client: { commands: new Map([["play", { default: { data: { name: "play" }, execute } }]]) },
    replied: false,
    deferred: false,
    async reply() { this.replied = true; },
    async deferReply() { this.deferred = true; },
    async editReply() { this.replied = true; },
  };
}

test("dispatcher logs direct, deferred, and completed replies once after the handler finishes", async (t) => {
  const logs = capture(t);
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const direct = mockInteraction(({ interaction }) => interaction.reply("private reply"));
  await interactionCreate(direct);

  const deferred = mockInteraction(({ interaction }) => interaction.deferReply());
  await interactionCreate(deferred);

  const editing = Promise.withResolvers();
  const completed = mockInteraction(async ({ interaction }) => {
    await interaction.deferReply();
    await editing.promise;
    await interaction.editReply("private edit");
  });
  const pending = interactionCreate(completed);
  assert.equal(logs.length, 2);
  now = 18;
  editing.resolve();
  await pending;

  assert.deepEqual(logs.map(({ args: [record] }) => record.replyOutcome), ["completed", "deferred", "completed"]);
  for (const { level, args: [record] } of logs) {
    assert.equal(level, "info");
    assert.equal(record.event, "interaction.completed");
    assert.equal(record.interactionId, "456");
    assert.equal(record.commandName, "play");
    assert.equal(record.outcome, "success");
  }
  assert.equal(logs[2].args[0].durationMs, 18);
  assert.doesNotMatch(JSON.stringify(logs), /private/);
});

test("dispatcher logs handled components and skips unrelated interactions", async (t) => {
  const logs = capture(t);
  const button = {
    id: "456",
    guildId: "123",
    customId: "queue:page:0",
    isButton: () => true,
    isChatInputCommand: () => false,
    client: { player: { queues: new Map() } },
    async update() { this.replied = true; },
  };
  await interactionCreate(button);
  await interactionCreate({ ...button, customId: "private-unhandled-control" });
  await interactionCreate({ ...mockInteraction(() => assert.fail("command should be ignored")), commandName: "private" });

  const select = {
    id: "789",
    customId: "setup:announcements",
    async reply() { this.replied = true; },
  };
  await interactionCreate(select);
  assert.deepEqual(logs.map(({ args: [record] }) => [record.componentType, record.replyOutcome, record.outcome]), [
    ["Button", "completed", "success"], ["ChannelSelect", "completed", "success"],
  ]);
  assert.doesNotMatch(JSON.stringify(logs), /customId|queue:page|setup:announcements|private/);
});

test("dispatcher classifies failures and reports failed error replies in the same safe record", async (t) => {
  const logs = capture(t);
  const rejected = mockInteraction(async () => {
    throw new CommandError("private input", "BOT_PERMISSIONS");
  });
  const response = t.mock.method(rejected, "reply");
  await interactionCreate(rejected);
  assert.equal(response.mock.calls[0].arguments[0], "private input");

  const failure = mockInteraction(async ({ interaction }) => {
    await interaction.deferReply();
    throw Object.assign(new TypeError("private"), {
      code: "private", cause: new Error("private"), stderr: "private", stdout: "https://example.org/?sig=private",
    });
  });
  failure.token = "private-token";
  failure.options = { url: "https://example.org/?sig=private" };
  failure.editReply = async () => { throw Object.assign(new Error("private"), { code: 50013 }); };
  await interactionCreate(failure);

  assert.deepEqual(logs.map(({ level, args: [record] }) => [
    level, record.outcome, record.replyOutcome, record.errorCode, record.replyErrorCode,
  ]), [
    ["warn", "failure", "completed", "BOT_PERMISSIONS", undefined],
    ["error", "failure", "deferred", "UNEXPECTED_ERROR", "50013"],
  ]);
  assert.equal(logs[1].args[0].errorType, "TypeError");
  assert.doesNotMatch(JSON.stringify(logs), /private|example\.org/);
});

test("a matching player failure is folded into the completion and unrelated failures stay visible", async (t) => {
  const logs = capture(t);
  const events = new EventEmitter();
  registerPlayerEvents({ events });
  const queue = { id: "789", guild: { id: "123" }, metadata: {} };
  const error = new Error("private");
  const unrelated = Object.assign(new Error("private"), { code: "EACCES" });
  const interaction = mockInteraction(async () => {
    events.emit(GuildQueueEvent.PlayerError, queue, error);
    events.emit(GuildQueueEvent.Error, queue, error);
    events.emit(GuildQueueEvent.Error, queue, unrelated);
    throw new CommandError("Could not start playback for this track.", "PLAYBACK_FAILED", { cause: error });
  });
  const reply = t.mock.method(interaction, "reply");

  await interactionCreate(interaction);

  assert.equal(reply.mock.calls[0].arguments[0], "Could not start playback for this track.");
  assert.equal(logs.length, 2);
  assert.equal(logs[0].args[0].code, "EACCES");
  assert.equal(logs[0].args[0].operation, "Player queue");
  assert.equal(logs[1].args[0].event, "interaction.completed");
  assert.equal(logs[1].args[0].errorCode, "PLAYBACK_FAILED");
  assert.equal(logs[1].args[0].playerErrorCode, "UNEXPECTED_ERROR");
  assert.equal(logs[1].args[0].queueId, "789");
  assert.doesNotMatch(JSON.stringify(logs), /private/);
});

test("a player error emitted after the interaction remains a background error", async (t) => {
  const logs = capture(t);
  const events = new EventEmitter();
  registerPlayerEvents({ events });
  const queue = { id: "789", guild: { id: "123" } };
  const ready = Promise.withResolvers();
  let late;
  await interactionCreate(mockInteraction(async ({ interaction }) => {
    late = ready.promise.then(() => events.emit(GuildQueueEvent.PlayerError, queue, new Error("private")));
    await interaction.reply("private");
  }));
  assert.equal(logs.length, 1);
  ready.resolve();
  await late;
  assert.equal(logs.length, 2);
  assert.equal(logs[1].args[0].operation, "Player stream");
  assert.equal(logs[1].args[0].interactionId, undefined);
  assert.doesNotMatch(JSON.stringify(logs), /private/);
});

test("a matching player event during the error reply is folded into the completion", async (t) => {
  const logs = capture(t);
  const events = new EventEmitter();
  registerPlayerEvents({ events });
  const queue = { id: "789", guild: { id: "123" } };
  const failure = new Error("private");
  const replyStarted = Promise.withResolvers();
  let playerEvent;
  const interaction = mockInteraction(() => {
    playerEvent = replyStarted.promise.then(() => events.emit(GuildQueueEvent.PlayerError, queue, failure));
    throw failure;
  });
  interaction.reply = async function () {
    replyStarted.resolve();
    await playerEvent;
    this.replied = true;
  };

  await interactionCreate(interaction);

  assert.equal(logs.length, 1);
  assert.equal(logs[0].args[0].event, "interaction.completed");
  assert.equal(logs[0].args[0].queueId, "789");
});

test("login and shutdown failures are fatal and omit private details", async (t) => {
  const logs = capture(t);
  const originalExitCode = process.exitCode;
  t.after(() => { process.exitCode = originalExitCode; });
  await handleLoginError({ code: "TokenInvalid", message: "private" }, { destroy: async () => {} });
  const lifecycle = createShutdown({
    client: { destroy() {} },
    player: { destroy() { throw new Error("private"); } },
    stopPlaybackRequests() {},
    runtime: {},
  });
  await lifecycle.shutdown();
  assert.deepEqual(logs.map(({ level, args }) => [level, args[0].operation]), [
    ["fatal", "Discord login"], ["fatal", "Player cleanup"],
  ]);
  assert.doesNotMatch(JSON.stringify(logs), /private/);
});
