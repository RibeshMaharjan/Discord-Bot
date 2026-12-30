import assert from "node:assert/strict";
import { test } from "node:test";
import { DiscordjsErrorCodes } from "discord.js";
import guildCreate from "../src/events/guildCreate.js";
import guildMemberAdd from "../src/events/guildMemberAdd.js";
import guildMemberRemove from "../src/events/guildMemberRemove.js";
import interactionCreate from "../src/events/interactionCreate.js";
import { buildError, CommandError } from "../src/utils/buildError.js";
import { catchAsync } from "../src/utils/catchAsync.js";
import { handleLoginError } from "../src/utils/errorHandler.js";
import logger from "../src/utils/logger.js";

const ANNOUNCEMENT_CHANNEL_ID = "1079103180853497967";

function mockGuild(id, channelId, channels = []) {
  return {
    id,
    client: {
      announcementSettings: {
        getChannelId: (guildId) => (guildId === id ? channelId : undefined),
        isOnboarded: () => false,
        setOnboarded: async () => {},
      },
    },
    members: { me: {} },
    channels: { cache: new Map(channels) },
  };
}

test("catchAsync preserves the handler context, results, and arguments", async () => {
  const errors = [];
  const context = {
    value: 4,
    run: catchAsync(function (value) {
      if (value < 0) throw new Error("negative");
      return this.value + value;
    }, (error, value) => errors.push([error.message, value])),
  };

  assert.equal(await context.run(2), 6);
  await context.run(-1);
  assert.deepEqual(errors, [["negative", -1]]);
});

test("buildError exposes only known messages", () => {
  assert.equal(buildError(new CommandError("No videos found.")).message, "No videos found.");
  assert.match(buildError({ code: "ERR_NO_RESULT" }).message, /^No results found/);
  assert.match(buildError({ code: "InteractionNotReplied" }).message, /respond in time/);
  assert.equal(buildError({ code: 10062 }).message, null);
  assert.deepEqual(buildError({ code: "private", message: "private" }), buildError(null));
});

test("invalid bot tokens trigger safe login guidance and player cleanup", async (t) => {
  const originalExitCode = process.exitCode;
  t.after(() => { process.exitCode = originalExitCode; });
  const log = t.mock.method(logger, "error", () => {});
  const destroy = t.mock.fn(async () => {});
  const error = Object.assign(new Error("private token"), { code: DiscordjsErrorCodes.TokenInvalid });

  const result = await handleLoginError(error, { destroy });

  assert.equal(result, false);
  assert.equal(process.exitCode, 1);
  assert.equal(destroy.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ["Discord login failed. Check that TOKEN is a valid bot token."],
  ]);
});

test("login and cleanup failures keep private details out of diagnostics", async (t) => {
  const originalExitCode = process.exitCode;
  t.after(() => { process.exitCode = originalExitCode; });
  const log = t.mock.method(logger, "error", () => {});
  const player = {
    async destroy() {
      throw Object.assign(new Error("private cleanup details"), { code: "ECONNRESET" });
    },
  };

  const result = await handleLoginError(new Error("private connection details"), player);

  assert.equal(result, false);
  assert.equal(process.exitCode, 1);
  assert.equal(log.mock.callCount(), 2);
  const calls = log.mock.calls.map(({ arguments: args }) => args);
  assert.match(calls[0][0], /connection.*Server Members Intent/);
  assert.deepEqual(calls[1], [{ code: "ECONNRESET" }, "Player cleanup failed (ECONNRESET)."]);
  assert.ok(calls.every((args) => !JSON.stringify(args).includes("private")));
});

test("failed commands and failed error delivery are handled at the dispatcher", async (t) => {
  const log = t.mock.method(logger, "error", () => {});

  for (const [replied, deferred, code, deliveryFails, expected] of [
    [false, false, "ERR_NO_RESULT", false, "reply"],
    [false, true, "ERR_NO_RESULT", false, "editReply"],
    [true, false, "ERR_NO_RESULT", false, "followUp"],
    [true, true, "ERR_NO_RESULT", true, "followUp"],
    [false, true, 10062, false, undefined],
  ]) {
    const calls = [];
    const record = (method) => async (message) => {
      calls.push(method);
      assert.match(message, /^No results found/);
      if (deliveryFails) throw new Error("private delivery details");
    };

    await interactionCreate({
      isChatInputCommand: () => true,
      commandName: "example",
      client: {
        commands: new Map([["example", {
          default: {
            execute: async () => { throw Object.assign(new Error("private"), { code }); },
          },
        }]]),
      },
      replied,
      deferred,
      reply: record("reply"),
      editReply: record("editReply"),
      followUp: record("followUp"),
    });
    assert.deepEqual(calls, expected === undefined ? [] : [expected]);
  }

  assert.equal(log.mock.callCount(), 6);
  const calls = log.mock.calls.map(({ arguments: args }) => args);
  assert.match(calls[4].join(" "), /error response/);
  assert.ok(calls.every((args) => !JSON.stringify(args).includes("private")));
});

test("member announcements and DMs run independently when either fails", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  t.mock.method(logger, "info", () => {});
  t.mock.method(logger, "warn", () => {});

  for (const [handler, failAnnouncement] of [[guildMemberAdd, true], [guildMemberRemove, false]]) {
    const calls = [];
    const channel = {
      guildId: "home",
      permissionsFor: () => ({ has: () => true }),
      send() {
        calls.push("channel");
        if (failAnnouncement) throw new Error("channel blocked");
      },
    };
    const member = {
      guild: mockGuild(channel.guildId, ANNOUNCEMENT_CHANNEL_ID, [[ANNOUNCEMENT_CHANNEL_ID, channel]]),
      async send() {
        calls.push("DM");
        if (!failAnnouncement) throw { code: 50007 };
      },
    };

    await handler(member);
    assert.deepEqual(calls, ["channel", "DM"]);
  }
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [
    [{ code: "UNEXPECTED_ERROR" }, "Join announcement failed (UNEXPECTED_ERROR)."],
    [{ code: "50007" }, "Goodbye DM could not deliver a DM (50007)."],
  ]);
});

test("member events only announce in a sendable channel in the event guild", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  t.mock.method(logger, "info", () => {});
  t.mock.method(logger, "warn", () => {});
  const send = t.mock.fn();
  const sendDm = t.mock.fn();
  const otherGuildChannel = { guildId: "other", send };
  const globalCache = new Map([[ANNOUNCEMENT_CHANNEL_ID, otherGuildChannel]]);

  for (const handler of [guildMemberAdd, guildMemberRemove]) {
    for (const channels of [
      [],
      [[ANNOUNCEMENT_CHANNEL_ID, otherGuildChannel]],
      [[ANNOUNCEMENT_CHANNEL_ID, { guildId: "home" }]],
      [[ANNOUNCEMENT_CHANNEL_ID, { guildId: "home", send, permissionsFor: () => ({ has: () => false }) }]],
    ]) {
      await handler({
        client: { channels: { cache: globalCache } },
        guild: mockGuild("home", ANNOUNCEMENT_CHANNEL_ID, channels),
        send: sendDm,
      });
    }
  }

  assert.equal(send.mock.callCount(), 0);
  assert.equal(sendDm.mock.callCount(), 0);
  assert.equal(log.mock.callCount(), 0);
});

test("member announcements and DMs wait for the server to be configured", async (t) => {
  t.mock.method(logger, "info", () => {});
  t.mock.method(logger, "warn", () => {});
  const send = t.mock.fn();
  const sendDm = t.mock.fn();
  const channel = { guildId: "home", send, permissionsFor: () => ({ has: () => true }) };
  const guild = mockGuild("home", undefined, [[ANNOUNCEMENT_CHANNEL_ID, channel]]);

  await guildMemberAdd({ guild, send: sendDm });
  await guildMemberRemove({ guild, send: sendDm });

  assert.equal(send.mock.callCount(), 0);
  assert.equal(sendDm.mock.callCount(), 0);
});
