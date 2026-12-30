import assert from "node:assert/strict";
import { test } from "node:test";
import { createShutdown } from "../src/shutdown.js";
import { playbackSignal, stopPlaybackRequests } from "../src/music/playback-session.js";
import logger from "../src/utils/logger.js";

test("shutdown gates new events, cancels playback, and drains accepted work once", async () => {
  const steps = [];
  const settingsWrite = Promise.withResolvers();
  const playerClosed = Promise.withResolvers();
  const loginFinished = Promise.withResolvers();
  const session = playbackSignal({});
  const runtime = { exit: () => assert.fail("Shutdown should finish before its deadline.") };
  const lifecycle = createShutdown({
    client: { destroy: () => steps.push("client") },
    player: {
      destroy: () => {
        steps.push("player");
        playerClosed.resolve();
      },
    },
    stopPlaybackRequests,
    runtime,
  });
  const event = lifecycle.track("Settings update", async () => {
    await settingsWrite.promise;
    steps.push("settings");
  });
  const accepted = event();
  const login = lifecycle.track("Discord login", () => loginFinished.promise)();
  const shutdown = lifecycle.shutdown();
  assert.equal(lifecycle.shutdown(), shutdown);
  assert.equal(event(), undefined);
  await playerClosed.promise;
  assert.equal(session.aborted, true);
  assert.equal(playbackSignal({}).aborted, true);
  // Settings are still pending and the Discord client must stay open.
  assert.deepEqual(steps, ["player"]);
  settingsWrite.resolve();
  await accepted;
  assert.deepEqual(steps, ["player", "settings"]);
  loginFinished.resolve();
  await login;
  await shutdown;
  await lifecycle.destroyPlayer();
  assert.deepEqual(steps, ["player", "settings", "client"]);
  assert.equal(runtime.exitCode, undefined);
});

test("player cleanup failure is sanitized and still closes the Discord client", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  const destroyClient = t.mock.fn();
  const runtime = {};
  const lifecycle = createShutdown({
    client: { destroy: destroyClient },
    player: { destroy: () => { throw new Error("private details"); } },
    stopPlaybackRequests: () => {},
    runtime,
  });
  await lifecycle.shutdown();
  assert.equal(runtime.exitCode, 1);
  assert.equal(destroyClient.mock.callCount(), 1);
  assert.match(log.mock.calls[0].arguments[1], /^Player cleanup failed/);
  assert.doesNotMatch(JSON.stringify(log.mock.calls), /private details/);
});

test("stalled shutdown forces a nonzero exit at the deadline", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  const exited = Promise.withResolvers();
  const lifecycle = createShutdown({
    client: { destroy: () => {} },
    player: { destroy: () => new Promise(() => {}) },
    stopPlaybackRequests: () => {},
    runtime: { exit: exited.resolve },
    timeoutMs: 10,
  });
  lifecycle.shutdown();
  assert.equal(await exited.promise, 1);
  assert.deepEqual(log.mock.calls[0].arguments, ["Bot shutdown timed out."]);
});

test("completed shutdown clears its deadline timer", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  t.mock.method(logger, "info", () => {});
  const exit = t.mock.fn();
  const lifecycle = createShutdown({
    client: { destroy: () => {} },
    player: { destroy: async () => {} },
    stopPlaybackRequests: () => {},
    runtime: { exit },
    timeoutMs: 10,
  });

  await lifecycle.shutdown();
  await new Promise((resolve) => setTimeout(resolve, 25));

  assert.equal(exit.mock.callCount(), 0);
  assert.equal(log.mock.callCount(), 0);
});
