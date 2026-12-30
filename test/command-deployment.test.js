import assert from "node:assert/strict";
import { test } from "node:test";
import { deployCommands } from "../src/command-deployment.js";
import { loadCommands } from "../src/load-commands.js";
import logger from "../src/utils/logger.js";

const definitions = (await loadCommands()).map((command) => command.default.data.toJSON());
const config = { applicationId: "11", guildId: "22" };

test("ordinary deployment replaces only the configured scope", async (t) => {
  const rest = { put: t.mock.fn() };
  await deployCommands(rest, config, definitions, []);
  await deployCommands(rest, { applicationId: "11" }, definitions, []);
  assert.deepEqual(rest.put.mock.calls.map((call) => call.arguments), [
    ["/applications/11/guilds/22/commands", { body: definitions }],
    ["/applications/11/commands", { body: definitions }],
  ]);
});

test("invalid sync arguments fail before REST access", async (t) => {
  const rest = { get: t.mock.fn(), put: t.mock.fn() };
  for (const args of [
    ["--sync-guilds"], ["--sync-guilds", "22,"], ["--sync-guilds", "22,18446744073709551616"],
    ["--unknown", "22"], ["--sync-guilds", "22", "33"],
  ]) {
    await assert.rejects(deployCommands(rest, config, definitions, args), /Expected|Discord ID/);
  }
  assert.equal(rest.get.mock.callCount(), 0);
  assert.equal(rest.put.mock.callCount(), 0);
});

test("sync edits only existing matching slash commands and skips unchanged copies", async (t) => {
  const stale = { id: "55", type: 1, name: "play", description: "Old" };
  const rest = {
    get: t.mock.fn(async () => [stale, { type: 2, name: "play" }, { type: 1, name: "custom" }]),
    patch: t.mock.fn(async (_route, { body }) => Object.assign(stale, body)),
  };
  const sync = () => deployCommands(rest, config, definitions, ["--sync-guilds", "33,33"]);
  await sync();
  await sync();
  assert.equal(rest.get.mock.callCount(), 2);
  assert.equal(rest.patch.mock.callCount(), 1);
  assert.equal(rest.patch.mock.calls[0].arguments[0], "/applications/11/guilds/33/commands/55");
  assert.equal(stale.options.length, 3);
  assert.equal(stale.description, definitions.find((command) => command.name === "play").description);
});

test("a failed guild leaves other targets eligible and fails the deployment safely", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  const rest = {
    get: t.mock.fn(async (route) => {
      if (route.includes("/22/")) throw new Error("private failure");
      return [];
    }),
  };
  await assert.rejects(deployCommands(rest, config, definitions, ["--sync-guilds", "22,33"]), /failed to sync/);
  assert.equal(rest.get.mock.callCount(), 2);
  assert.equal(log.mock.callCount(), 1);
  assert.match(log.mock.calls[0].arguments[1], /Guild 22/);
  assert.doesNotMatch(JSON.stringify(log.mock.calls), /private/);
});
