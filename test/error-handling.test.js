import assert from "node:assert/strict";
import { test } from "node:test";
import guildMemberAdd from "../src/events/guildMemberAdd.js";
import guildMemberRemove from "../src/events/guildMemberRemove.js";
import interactionCreate from "../src/events/interactionCreate.js";
import { buildError, CommandError } from "../src/utils/buildError.js";
import { catchAsync } from "../src/utils/catchAsync.js";

const ANNOUNCEMENT_CHANNEL_ID = "1079103180853497967";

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

test("failed commands and failed error delivery are handled at the dispatcher", async (t) => {
  const logger = t.mock.method(console, "error", () => {});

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

  assert.equal(logger.mock.callCount(), 6);
  assert.match(logger.mock.calls[4].arguments[0], /error response/);
  assert.ok(logger.mock.calls.every(({ arguments: args }) => !args.join(" ").includes("private")));
});

test("member announcements and DMs run independently when either fails", async (t) => {
  const logger = t.mock.method(console, "error", () => {});
  t.mock.method(console, "log", () => {});

  for (const [handler, failAnnouncement] of [[guildMemberAdd, true], [guildMemberRemove, false]]) {
    const calls = [];
    const channel = {
      guildId: "home",
      send() {
        calls.push("channel");
        if (failAnnouncement) throw new Error("channel blocked");
      },
    };
    const member = {
      guild: {
        id: channel.guildId,
        channels: { cache: new Map([[ANNOUNCEMENT_CHANNEL_ID, channel]]) },
      },
      async send() {
        calls.push("DM");
        if (!failAnnouncement) throw { code: 50007 };
      },
    };

    await handler(member);
    assert.deepEqual(calls, ["channel", "DM"]);
  }
  assert.deepEqual(logger.mock.calls.map(({ arguments: args }) => args[0]), [
    "Join announcement failed (UNEXPECTED_ERROR).",
    "Goodbye DM could not deliver a DM (50007).",
  ]);
});

test("member events only announce in a sendable channel in the event guild", async (t) => {
  const logger = t.mock.method(console, "error", () => {});
  t.mock.method(console, "log", () => {});
  const send = t.mock.fn();
  const sendDm = t.mock.fn();
  const otherGuildChannel = { guildId: "other", send };
  const globalCache = new Map([[ANNOUNCEMENT_CHANNEL_ID, otherGuildChannel]]);

  for (const handler of [guildMemberAdd, guildMemberRemove]) {
    for (const channels of [
      [],
      [[ANNOUNCEMENT_CHANNEL_ID, otherGuildChannel]],
      [[ANNOUNCEMENT_CHANNEL_ID, { guildId: "home" }]],
    ]) {
      await handler({
        client: { channels: { cache: globalCache } },
        guild: { id: "home", channels: { cache: new Map(channels) } },
        send: sendDm,
      });
    }
  }

  assert.equal(send.mock.callCount(), 0);
  assert.equal(sendDm.mock.callCount(), 0);
  assert.equal(logger.mock.callCount(), 0);
});
