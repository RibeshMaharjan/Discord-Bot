import assert from "node:assert/strict";
import { AsyncResource } from "node:async_hooks";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { GuildQueueEvent, Player, Track } from "discord-player";
import { Client, GatewayIntentBits, Guild } from "discord.js";
import playCommand from "../src/commands/play.js";
import interactionCreate from "../src/events/interactionCreate.js";
import { registerPlayerEvents } from "../src/music/player-events.js";
import logger from "../src/utils/logger.js";

function setupPlayback(t) {
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
  const guild = new Guild(client, { id: "123456789012345678", unavailable: true });
  client.guilds.cache.set(guild.id, guild);
  const voice = { id: "456", permissionsFor: () => ({ has: () => true }) };
  Object.defineProperty(guild.members, "me", { value: { voice: { channelId: voice.id } } });
  const player = new Player(client, { lagMonitor: 0, queryCache: null, overrideFallbackContext: false });
  const queue = player.nodes.create(guild, { leaveOnEnd: false });
  queue.dispatcher = Object.assign(new EventEmitter(), { channel: voice, voiceConnection: new EventEmitter() });
  t.after(async () => {
    queue.dispatcher = null;
    await player.destroy();
    client.destroy();
  });

  const track = new Track(player, { title: "Test track", url: "https://example.com/audio", duration: "0:45" });
  const extractionFailure = t.mock.fn();
  player.events.on(GuildQueueEvent.PlayerError, extractionFailure);
  t.mock.method(player.extractors, "loadMulti", async () => {});
  t.mock.method(player, "search", async () => ({ isEmpty: () => false, tracks: [track] }));
  const interaction = {
    guild,
    member: { voice: { channel: voice } },
    options: { getString: (name) => name === "song" ? "Test track" : null },
    deferReply: t.mock.fn(),
    editReply: t.mock.fn(),
  };
  const run = () => player.context.provide({ guild }, () => playCommand.execute({ interaction }));
  return { queue, player, track, interaction, extractionFailure, run };
}

test("/play reports an extraction failure emitted by Discord Player during startup", async (t) => {
  const { queue, player, track, interaction, extractionFailure, run } = setupPlayback(t);
  queue.onBeforeCreateStream = async () => { throw new Error("Fixture stream failure"); };

  await assert.rejects(run(), /Could not start playback/);
  assert.equal(extractionFailure.mock.callCount(), 1);
  assert.equal(extractionFailure.mock.calls[0].arguments[2], track);
  assert.equal(interaction.editReply.mock.callCount(), 0);
  assert.equal(queue.tasksQueue.size, 0);
  assert.equal(player.events.listenerCount(GuildQueueEvent.PlayerError), 1);
});

test("/play ignores startup errors from other tracks or queues", async (t) => {
  const { queue, player, track, interaction, extractionFailure, run } = setupPlayback(t);
  const playStream = t.mock.fn(async (resource) => {
    const error = new Error("Unrelated stream failure");
    player.events.emit(GuildQueueEvent.PlayerError, queue, error, { url: track.url });
    player.events.emit(GuildQueueEvent.PlayerError, { id: "other" }, error, track);
    queue.dispatcher.audioResource = resource;
  });
  queue.dispatcher.playStream = playStream;
  track.setResource({ metadata: track });

  await run();
  assert.equal(extractionFailure.mock.callCount(), 2);
  assert.equal(playStream.mock.callCount(), 1);
  assert.match(interaction.editReply.mock.calls[0].arguments[0].embeds[0].toJSON().description, /Added/);
  assert.equal(queue.tasksQueue.size, 0);
  assert.equal(player.events.listenerCount(GuildQueueEvent.PlayerError), 1);
});

test("/play includes a startup failure emitted outside the interaction context once", async (t) => {
  const { queue, player, track, interaction } = setupPlayback(t);
  queue.metadata = { customMetadata: new Map() };
  registerPlayerEvents(player);
  const source = new AsyncResource("player fixture");
  t.after(() => source.emitDestroy());
  const failure = new Error("private stream detail");
  t.mock.method(queue.node, "play", async () => {
    source.runInAsyncScope(() => player.events.emit(GuildQueueEvent.PlayerError, queue, failure, track));
  });
  const log = t.mock.method(logger, "error", () => {});
  interaction.id = "123";
  interaction.commandName = "play";
  interaction.isChatInputCommand = () => true;
  interaction.client = { commands: new Map([["play", { default: playCommand }]]) };
  interaction.deferReply.mock.mockImplementation(async () => { interaction.deferred = true; });
  interaction.editReply.mock.mockImplementation(async () => { interaction.replied = true; });

  await player.context.provide({ guild: interaction.guild }, () => interactionCreate(interaction));

  assert.equal(log.mock.callCount(), 1);
  const [record] = log.mock.calls[0].arguments;
  assert.equal(record.event, "interaction.completed");
  assert.equal(record.queueId, queue.id);
  assert.equal(record.errorCode, "PLAYBACK_FAILED");
  assert.equal(record.replyOutcome, "completed");
  assert.doesNotMatch(JSON.stringify(record), /private/);
  assert.deepEqual(interaction.editReply.mock.calls[0].arguments, ["Could not start playback for this track."]);
});
