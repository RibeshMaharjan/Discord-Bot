import { SlashCommandBuilder } from "discord.js";
import { requireQueue } from "../utils/validation.js";
import { buildQueueReply, EMPTY_QUEUE_MESSAGE } from "../utils/queuePagination.js";

/**
 * Anyone viewing the queue can change the page for everyone without affecting playback.
 */
export default {
  data: new SlashCommandBuilder()
    .setName("queue")
    .setDescription("Shows the songs in the queue"),

  execute: async ({ interaction }) => {
    const queue = requireQueue(
      interaction.client.player.queues.get(interaction.guildId),
      EMPTY_QUEUE_MESSAGE
    );

    await interaction.reply(buildQueueReply({ queue }));
  },
};
