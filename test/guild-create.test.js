import assert from "node:assert/strict";
import { test } from "node:test";
import { ChannelType, ComponentType, MessageFlags, PermissionsBitField, SlashCommandBuilder } from "discord.js";
import guildCreate from "../src/events/guildCreate.js";
import logger from "../src/utils/logger.js";
import interactionCreate from "../src/events/interactionCreate.js";

const SELECT_MENU_CUSTOM_ID = "setup:announcements";

function createSettings() {
  const state = { channelIds: new Map(), onboarded: new Set() };
  return {
    getChannelId: (guildId) => state.channelIds.get(guildId),
    isOnboarded: (guildId) => state.onboarded.has(guildId),
    async setChannelId(guildId, channelId) {
      state.channelIds.set(guildId, channelId);
    },
    async setOnboarded(guildId) {
      state.onboarded.add(guildId);
    },
  };
}

function makeChannel(id, guildId, { sendable = true, send, type = ChannelType.GuildText } = {}) {
  return {
    id,
    guildId,
    type,
    send: send ?? (sendable ? (async () => {}) : undefined),
    permissionsFor: () => ({ has: () => sendable }),
  };
}

function mockGuild({ id = "home", systemChannel = null, channels = [], settings = null, commands = null, fetchOwner } = {}) {
  const guild = {
    id,
    client: {
      announcementSettings: settings ?? createSettings(),
      commands: commands ?? new Map(),
    },
    members: { me: {} },
    channels: { cache: new Map(channels.map((channel) => [channel.id, channel])) },
    systemChannel,
    fetchOwner,
  };
  return guild;
}

test("guildCreate does nothing when the server already has an announcement channel", async (t) => {
  const send = t.mock.fn();
  const settings = createSettings();
  await settings.setChannelId("home", "chan-1");
  const channel = makeChannel("chan-1", "home", { send });
  const guild = mockGuild({ id: "home", channels: [channel], settings, systemChannel: channel });

  await guildCreate(guild);

  assert.equal(send.mock.callCount(), 0);
});

test("guildCreate skips servers that are already onboarded", async (t) => {
  const send = t.mock.fn();
  const settings = createSettings();
  await settings.setOnboarded("home");
  const channel = makeChannel("chan-1", "home", { send });
  const guild = mockGuild({ id: "home", channels: [channel], settings, systemChannel: channel });

  await guildCreate(guild);

  assert.equal(send.mock.callCount(), 0);
  assert.equal(settings.isOnboarded("home"), true);
});

test("guildCreate posts an onboarding prompt with a select menu to the system channel, only once per server", async (t) => {
  const systemSend = t.mock.fn();
  const channelSend = t.mock.fn();
  const settings = createSettings();
  const systemChannel = makeChannel("sys", "home", { send: systemSend });
  const channels = Array.from({ length: 26 }, (_, index) =>
    makeChannel(`channel-${index}`, "home", { send: channelSend })
  );
  const fetchOwner = t.mock.fn();
  const guild = mockGuild({ id: "home", channels, settings, systemChannel, fetchOwner });

  await Promise.all([guildCreate(guild), guildCreate(guild)]);

  assert.equal(systemSend.mock.callCount(), 1);
  assert.equal(channelSend.mock.callCount(), 0);
  assert.equal(fetchOwner.mock.callCount(), 0);
  assert.equal(settings.isOnboarded("home"), true);

  const message = systemSend.mock.calls[0].arguments[0];
  assert.match(message.content, /Thanks for adding me/);
  assert.ok(Array.isArray(message.components));
  const row = message.components[0];
  assert.equal(row.type, ComponentType.ActionRow);
  const menu = row.components[0];
  assert.equal(menu.custom_id, SELECT_MENU_CUSTOM_ID);
  assert.equal(menu.type, ComponentType.ChannelSelect);
  assert.deepEqual(menu.channel_types, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
  assert.equal(menu.options, undefined);
});

test("guildCreate falls back to the first sendable channel when the system channel is unavailable", async (t) => {
  const firstSend = t.mock.fn();
  const secondSend = t.mock.fn();
  const settings = createSettings();
  const first = makeChannel("chan-1", "home", { send: firstSend });
  const second = makeChannel("chan-2", "home", { send: secondSend });
  const fetchOwner = t.mock.fn();
  const guild = mockGuild({ id: "home", channels: [first, second], settings, fetchOwner });

  await guildCreate(guild);

  assert.equal(firstSend.mock.callCount(), 1);
  assert.equal(secondSend.mock.callCount(), 0);
  assert.equal(fetchOwner.mock.callCount(), 0);
});

test("guildCreate fetches and DMs the owner once when no sendable channel exists", async (t) => {
  const dmSend = t.mock.fn();
  const fetchOwner = t.mock.fn(async () => ({ user: { send: dmSend } }));
  const guild = mockGuild({ fetchOwner });

  await guildCreate(guild);
  await guildCreate(guild);

  assert.equal(fetchOwner.mock.callCount(), 1);
  assert.equal(dmSend.mock.callCount(), 1);
  const message = dmSend.mock.calls[0].arguments[0];
  assert.match(message.content, /could not find a channel/);
});

test("guildCreate registers the slash commands for the guild", async (t) => {
  const settings = createSettings();
  const commandData = new SlashCommandBuilder().setName("setup").setDescription("Configure");
  const commandModule = { default: { data: commandData, execute: async () => {} } };
  const commands = new Map([["setup", commandModule]]);
  const guildCommandsSet = t.mock.fn();
  const guild = mockGuild({
    id: "home",
    channels: [],
    settings,
    commands,
    systemChannel: null,
    fetchOwner: async () => ({ user: { send: async () => {} } }),
  });
  guild.commands = { set: guildCommandsSet };

  await guildCreate(guild);

  assert.equal(guildCommandsSet.mock.callCount(), 1);
  const [commandList] = guildCommandsSet.mock.calls[0].arguments;
  assert.equal(commandList.length, 1);
  assert.equal(commandList[0].name, "setup");
});

test("guildCreate retries registration after a failed attempt without repeating onboarding", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  const send = t.mock.fn();
  const guild = mockGuild({
    commands: new Map([["setup", { data: { name: "setup" } }]]),
    systemChannel: makeChannel("system", "home", { send }),
  });
  const set = t.mock.fn(async () => {
    if (set.mock.callCount() === 0) {
      throw Object.assign(new Error("private registration details"), { code: "ECONNRESET" });
    }
  });
  guild.commands = { set };

  await guildCreate(guild);
  await guildCreate(guild);

  assert.equal(set.mock.callCount(), 2);
  assert.equal(send.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    [{ code: "ECONNRESET" }, "Guild command registration failed (ECONNRESET)."],
  ]);
});

test("guildCreate logs a failed owner lookup once without exposing private details", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  const fetchOwner = t.mock.fn(async () => {
    throw new Error("private lookup details");
  });

  await guildCreate(mockGuild({ fetchOwner }));

  assert.equal(fetchOwner.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    [{ code: "UNEXPECTED_ERROR" }, "Guild owner DM failed (UNEXPECTED_ERROR)."],
  ]);
});

test("guildCreate logs a blocked owner DM once without exposing private details", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  const send = t.mock.fn(async () => {
    throw Object.assign(new Error("private DM details"), { code: 50007 });
  });
  const guild = mockGuild({ fetchOwner: async () => ({ user: { send } }) });

  await guildCreate(guild);

  assert.equal(send.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    [{ code: "50007" }, "Guild owner DM could not deliver a DM (50007)."],
  ]);
});

test("select menu interaction sets the announcement channel", async (t) => {
  const settings = createSettings();
  const channel = makeChannel("chan-1", "home", { send: t.mock.fn() });
  const guild = mockGuild({ id: "home", channels: [channel], settings });
  const pending = Promise.withResolvers();
  const save = settings.setChannelId.bind(settings);
  settings.setChannelId = async (...args) => {
    await pending.promise;
    await save(...args);
  };
  const interaction = {
    customId: SELECT_MENU_CUSTOM_ID,
    guild,
    values: ["chan-1"],
    memberPermissions: { has: (flag) => flag === PermissionsBitField.Flags.ManageGuild },
    client: { announcementSettings: settings },
    deferReply: t.mock.fn(async () => { interaction.deferred = true; }),
    editReply: t.mock.fn(),
    reply: t.mock.fn(),
  };

  const processing = interactionCreate(interaction);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(interaction.deferReply.mock.callCount(), 1);
  assert.deepEqual(interaction.deferReply.mock.calls[0].arguments, [{ flags: MessageFlags.Ephemeral }]);
  assert.equal(interaction.editReply.mock.callCount(), 0);
  pending.resolve();
  await processing;
  assert.equal(settings.getChannelId("home"), "chan-1");
  assert.equal(interaction.editReply.mock.callCount(), 1);
  assert.match(interaction.editReply.mock.calls[0].arguments[0], /<#chan-1>/);
  assert.equal(interaction.reply.mock.callCount(), 0);

  t.mock.method(console, "error", () => {});
  settings.setChannelId = async () => { throw new Error("Private storage failure"); };
  const retry = { ...interaction, deferred: false, editReply: t.mock.fn() };
  retry.deferReply = async () => { retry.deferred = true; };
  await interactionCreate(retry);
  assert.equal(retry.editReply.mock.callCount(), 1);
  assert.equal(retry.editReply.mock.calls[0].arguments[0], "An error occurred while executing that command.");
  assert.equal(retry.reply.mock.callCount(), 0);
});

test("select menu interaction requires the Manage Server permission", async (t) => {
  const settings = createSettings();
  const channel = makeChannel("chan-1", "home", { send: t.mock.fn() });
  const guild = mockGuild({ id: "home", channels: [channel], settings });
  const reply = t.mock.fn(async () => {});
  const interaction = {
    customId: SELECT_MENU_CUSTOM_ID,
    guild,
    values: ["chan-1"],
    memberPermissions: { has: () => false },
    client: { announcementSettings: settings },
    reply,
  };

  await interactionCreate(interaction);

  assert.equal(settings.getChannelId("home"), undefined);
  assert.equal(reply.mock.callCount(), 1);
  assert.match(reply.mock.calls[0].arguments[0].content, /Manage Server permission/);
});

test("select menu interaction rejects an unknown channel", async (t) => {
  const settings = createSettings();
  const guild = mockGuild({ id: "home", channels: [], settings });
  const reply = t.mock.fn(async () => {});
  const interaction = {
    customId: SELECT_MENU_CUSTOM_ID,
    guild,
    values: ["missing"],
    memberPermissions: { has: (flag) => flag === PermissionsBitField.Flags.ManageGuild },
    client: { announcementSettings: settings },
    reply,
  };

  await interactionCreate(interaction);

  assert.equal(reply.mock.callCount(), 1);
  assert.match(reply.mock.calls[0].arguments[0].content, /no longer exists/);
});

test("select menu interaction rejects a channel that is not sendable", async (t) => {
  const settings = createSettings();
  const channel = makeChannel("chan-1", "home", { sendable: false, send: t.mock.fn() });
  const guild = mockGuild({ id: "home", channels: [channel], settings });
  const reply = t.mock.fn(async () => {});
  const interaction = {
    customId: SELECT_MENU_CUSTOM_ID,
    guild,
    values: ["chan-1"],
    memberPermissions: { has: (flag) => flag === PermissionsBitField.Flags.ManageGuild },
    client: { announcementSettings: settings },
    reply,
  };

  await interactionCreate(interaction);

  assert.equal(settings.getChannelId("home"), undefined);
  assert.equal(reply.mock.callCount(), 1);
  assert.match(reply.mock.calls[0].arguments[0].content, /don't have permission/);
});
