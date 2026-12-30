import { useQueue } from "discord-player";
import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { requireQueue } from "../utils/validation.js";
import { buildQueueReply } from "../utils/queuePagination.js";

/**
 * This modules defines queue command, allowing user to view the songs in the queue.
 * Checks if a queue exists, lists the songs in the queue.
 */
export default {
  /*
   * Defines the slash command's name and description
   */
  data: new SlashCommandBuilder()
    .setName("queue")
    .setDescription("Shows the songs in the queue"),

  /*
   * Handles the execution fo the queue command.
   * @param {Object} options - Contains the bot client and interaction data.
   */
  execute: async ({ interaction }) => {
    const queue = requireQueue(
      useQueue(interaction.guild),
      "There is no song playing"
    );

    // Sends a embed message showing the current song and queue list
    await interaction.reply({
      embeds: [buildQueueReply({ queue, noQueueMessage: "There is no song playing" })],
    });
  },
};
