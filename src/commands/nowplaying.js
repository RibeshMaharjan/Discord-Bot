import { useQueue } from "discord-player";
import { SlashCommandBuilder } from "discord.js";
import { requireCurrentTrack, requireQueue } from "../utils/validation.js";

/**
 * This modules defines nowplaying command, allowing user to view the currently playing song.
 * Checks if a queue exits, resume the current song, and replies with message confirming that the song has been paused.
 */
export default {
  /*
   * Defines the slash command's name and description
   */
  data: new SlashCommandBuilder()
    .setName("nowplaying")
    .setDescription("Display the currently playing song"),

  /*
   * Handles the execution of the resume command.
   * @param {Object} options - Contains the bot client and interaction data.
   */
  execute: async ({ interaction }) => {
    const queue = requireQueue(
      useQueue(interaction.guild),
      "There is no song in the queue."
    );
    const currentSong = requireCurrentTrack(queue);
    // Send the currently playing song information
    return interaction.reply(
      `Now playing: ${currentSong.title}\n${queue.node.createProgressBar()}`
    );
  },
};
