import assert from "node:assert/strict";
import { test } from "node:test";
import { ComponentType, MessageFlags } from "discord.js";
import queueCommand from "../src/commands/queue.js";
import interactionCreate from "../src/events/interactionCreate.js";
import { buildQueueReply } from "../src/utils/queuePagination.js";

function createQueue(count, currentTrack = { title: "Playing now" }) {
  const data = Array.from({ length: count }, (_, i) => ({
    title: `Track ${i + 1}`.padEnd(50, "x"),
    duration: "03:00",
  }));
  return { currentTrack, tracks: { data } };
}

function render(queue, page = 0) {
  const { embeds, components } = buildQueueReply({ queue, page });
  assert.equal(embeds.length, 1);
  const embed = embeds[0].toJSON();
  assert.ok(embed.description.length <= 4096);
  return { ...embed, rows: components.map((row) => row.toJSON()) };
}

function mockInteraction(t, queue) {
  return {
    guildId: "123",
    client: { player: { queues: { get: t.mock.fn(() => queue) } } },
    reply: t.mock.fn(),
    update: t.mock.fn(),
    isButton: () => true,
    isChatInputCommand: () => false,
  };
}

test("an empty queue distinguishes stopped playback from a current track", () => {
  const stopped = render(createQueue(0, null));
  assert.equal(stopped.description, "There is no song playing");
  assert.deepEqual(stopped.rows, []);
  const playing = render(createQueue(0));
  assert.match(playing.description, /Playing now/);
  assert.deepEqual(playing.rows, []);
});

test("one or two upcoming tracks fit in one embed without buttons", () => {
  for (const count of [1, 2]) {
    const { description, footer, rows } = render(createQueue(count, null));
    assert.match(description, /Track 1/);
    assert.ok(description.includes(`Track ${count}`));
    assert.equal(footer.text, "Page 1 of 1");
    assert.deepEqual(rows, []);
  }
});

test("long titles are shortened without splitting emoji", () => {
  const title = "a".repeat(46) + "🎶" + "b".repeat(10);
  const queue = createQueue(1, { title });
  queue.tracks.data[0].title = title;
  const { description } = render(queue);
  assert.equal(description.isWellFormed(), true);
  assert.equal(description.match(/a{46}\.\.\./g)?.length, 2);
});

test("exactly 4096 characters fit and one more moves the last track to page two", () => {
  const queue = createQueue(75);
  for (const track of queue.tracks.data) track.title = "x";
  // Each one-character title has room for 49 more characters before truncation.
  // Padding after rendering accounts for the exact length of the header and track numbers.
  let remaining = 4096 - render(queue).description.length;
  for (const track of queue.tracks.data) {
    const padding = Math.min(remaining, 49);
    track.title += "x".repeat(padding);
    remaining -= padding;
  }

  const exact = render(queue);
  assert.equal(exact.description.length, 4096);
  assert.deepEqual(exact.rows, []);
  queue.tracks.data.at(-1).title += "y";
  const first = render(queue);
  const second = render(queue, 1);
  assert.equal(first.footer.text, "Page 1 of 2");
  assert.doesNotMatch(first.description, /75\)/);
  assert.match(second.description, /75\) .*xy/);
});

test("large queues keep global order and expose only adjacent pages", () => {
  const queue = createQueue(210);
  const pages = Number(render(queue).footer.text.split(" of ")[1]);
  assert.ok(pages >= 3);
  const positions = [];
  for (let page = 0; page < pages; page++) {
    const { description, footer, rows } = render(queue, page);
    assert.match(description, /Playing now/);
    assert.equal(footer.text, `Page ${page + 1} of ${pages}`);
    for (const [, position, title] of description.matchAll(/^(\d+)\) .*Track (\d+)/gm)) {
      assert.equal(position, title);
      positions.push(Number(position));
    }
    assert.equal(rows.length, 1);
    assert.equal(rows[0].type, ComponentType.ActionRow);
    const [previous, next] = rows[0].components;
    assert.equal(previous.type, ComponentType.Button);
    assert.equal(next.type, ComponentType.Button);
    assert.equal(previous.label, "Previous");
    assert.equal(next.label, "Next");
    assert.equal(previous.disabled, page === 0);
    assert.equal(next.disabled, page === pages - 1);
    if (page > 0) assert.equal(previous.custom_id, `queue:page:${page - 1}`);
    if (page < pages - 1) assert.equal(next.custom_id, `queue:page:${page + 1}`);
  }
  assert.deepEqual(positions, queue.tracks.data.map((_, i) => i + 1));
});

test("/queue replies once and buttons update that message in both directions", async (t) => {
  const queue = createQueue(210);
  const command = mockInteraction(t, queue);
  await queueCommand.execute({ interaction: command });
  assert.equal(command.reply.mock.callCount(), 1);
  assert.deepEqual(command.client.player.queues.get.mock.calls[0].arguments, ["123"]);
  let [message] = command.reply.mock.calls[0].arguments;

  for (const [button, expected] of [[1, 2], [1, 3], [0, 2]]) {
    const interaction = mockInteraction(t, queue);
    interaction.customId = message.components[0].toJSON().components[button].custom_id;
    await interactionCreate(interaction);
    assert.equal(interaction.reply.mock.callCount(), 0);
    assert.equal(interaction.update.mock.callCount(), 1);
    [message] = interaction.update.mock.calls[0].arguments;
    assert.match(message.embeds[0].toJSON().footer.text, new RegExp(`^Page ${expected} of `));
  }
});

test("stale buttons follow the live queue and clear controls after playback ends", async (t) => {
  for (const queue of [createQueue(100), createQueue(1), null]) {
    const interaction = mockInteraction(t, queue);
    interaction.customId = "queue:page:3";
    await interactionCreate(interaction);
    assert.equal(interaction.update.mock.callCount(), 1);
    const [{ embeds, components }] = interaction.update.mock.calls[0].arguments;
    const { footer, description } = embeds[0].toJSON();
    if (queue === null) {
      assert.equal(description, "There is no song playing");
    } else {
      assert.equal(footer.text, queue.tracks.data.length === 1 ? "Page 1 of 1" : "Page 2 of 2");
    }
    if (queue === null || queue.tracks.data.length === 1) assert.deepEqual(components, []);
  }
});

test("malformed page IDs receive a private reply without looking up a queue", async (t) => {
  for (const value of ["", "abc", "-1", "1.2", "9007199254740992"]) {
    const interaction = mockInteraction(t, null);
    interaction.customId = `queue:page:${value}`;
    await interactionCreate(interaction);
    assert.equal(interaction.client.player.queues.get.mock.callCount(), 0);
    assert.equal(interaction.update.mock.callCount(), 0);
    assert.equal(interaction.reply.mock.callCount(), 1);
    assert.deepEqual(interaction.reply.mock.calls[0].arguments[0], {
      content: "Invalid page number.",
      flags: MessageFlags.Ephemeral,
    });
  }
});

test("unrelated controls and non-button interactions are ignored", async (t) => {
  for (const customId of ["queue:invalid", "queue", "queue:page:1"]) {
    const interaction = mockInteraction(t, null);
    interaction.customId = customId;
    interaction.isButton = () => customId !== "queue:page:1";
    await interactionCreate(interaction);
    assert.equal(interaction.reply.mock.callCount(), 0);
    assert.equal(interaction.update.mock.callCount(), 0);
  }
});

test("queue buttons outside a guild are rejected privately", async (t) => {
  const interaction = mockInteraction(t, null);
  interaction.guildId = null;
  interaction.customId = "queue:page:1";
  await interactionCreate(interaction);
  assert.equal(interaction.client.player.queues.get.mock.callCount(), 0);
  assert.equal(interaction.update.mock.callCount(), 0);
  assert.equal(interaction.reply.mock.calls[0].arguments[0].flags, MessageFlags.Ephemeral);
});
