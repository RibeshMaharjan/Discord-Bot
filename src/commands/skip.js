import { useQueue } from "discord-player";
import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import {
  requireCurrentTrack,
  requirePlaybackControlAccess,
  requireQueue,
} from "../utils/validation.js";

/**
 * This modules defines skip command, allowing user to skip the current song.
 * Checks if a queue exits, skips the current song, and replies with embed message showing the details of current song.
 */
export default {
  /*
   * Defines the slash command's name and description
   */
  data: new SlashCommandBuilder()
    .setName("skip")
    .setDescription("Skip the current song"),
  /*
   * Handles the execution of the skip command
   * @param {Object} options - Contains the bot client and interaction data.
   */
  execute: async ({ interaction }) => {
    const queue = requireQueue(useQueue(interaction.guild), "Queue is Empty!");
    const currentSong = requireCurrentTrack(queue);
    requirePlaybackControlAccess(interaction);

    if (!queue.node.skip()) {
      return interaction.reply("Could not skip the current song.");
    }

    // Sends a reply with new embed message showing song's details.
    await interaction.reply({
      embeds: [
        new EmbedBuilder().setDescription(`Skipped **${currentSong.title}**`),
      ],
    });
  },
};
