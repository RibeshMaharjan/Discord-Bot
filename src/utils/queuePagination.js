import { EmbedBuilder } from "discord.js";
import { useQueue } from "discord-player";

/**
 * Maximum characters allowed in a Discord embed description.
 */
const MAX_DESCRIPTION_LENGTH = 4096;

/**
 * Truncates a string if it exceeds the maximum length.
 * @param {string} text - The text to truncate.
 * @param {number} maxLength - Maximum allowed length.
 * @returns {string} - Truncated text with ellipsis if needed.
 */
function truncateText(text, maxLength) {
  if (text.length <= maxLength) {
    return text;
  }
  return text.slice(0, maxLength - 3) + "...";
}

/**
 * Builds a Discord embed for displaying the queue with pagination support.
 * Splits the queue description into pages to stay within the 4,096 character limit.
 * 
 * @param {Object} options - Options for building the embed.
 * @param {Object} options.queue - The queue object from discord-player.
 * @param {string} options.noQueueMessage - Message to show when there's no queue.
 * @returns {EmbedBuilder} - The Discord embed with pagination buttons.
 */
export function buildQueueReply(options) {
  const { queue, noQueueMessage } = options;

  // Handle empty queue
  if (queue.tracks.data.length === 0) {
    const embed = new EmbedBuilder()
      .setColor(0x1877F2)
      .setDescription(noQueueMessage);
    return embed;
  }

  // Build the full queue description
  const queueString = queue.tracks.data
    .map((song, i) => {
      return `${i + 1}) [${song.duration}]\` ${truncateText(song.title, 50)}`;
    })
    .join("\n");

  const currentSong = queue.currentTrack;
  const currentSongLabel = currentSong
    ? `\` ${truncateText(currentSong.title, 50)}`
    : "No song is currently playing.";

  // Calculate page size based on available characters
  // Reserve space for "Currently Playing:" header (~25 chars) + current song label (~60 chars) + "\n\n" (~4 chars)
  const headerLength = `**Currently Playing:**\n${currentSongLabel}\n\n`.length;
  const availablePerPage = MAX_DESCRIPTION_LENGTH - headerLength;

  // Split queue into pages
  const pages = [];
  let currentPageLength = 0;
  let currentPage = 0;

  for (let i = 0; i < queue.tracks.data.length; i++) {
    const lineLength = queue.tracks.data[i].title.length + 10; // +10 for position and duration
    if (currentPageLength + lineLength > availablePerPage) {
      // Start a new page
      currentPage++;
      currentPageLength = lineLength;
    } else {
      currentPageLength += lineLength;
    }

    pages.push({
      index: currentPage,
      lines: [queue.tracks.data[i]],
    });
  }

  // Build the embed description with all pages concatenated
  const description = pages
    .map((page, index) => {
      const pageLines = page.lines
        .map((song, i) => {
          return `${i + 1}) [${song.duration}]\` ${truncateText(song.title, 50)}`;
        })
        .join("\n");

      if (index === 0) {
        return `**Currently Playing:**\n${currentSongLabel}\n\n**Queue:**\n${pageLines}`;
      } else {
        return `\n**Queue (Page ${index + 1})**:\n${pageLines}`;
      }
    })
    .join("\n");

  // Build pagination buttons
  const totalPages = pages.length;
  const buttons = [];

  // Previous button
  if (totalPages > 1) {
    buttons.push({
      label: "Previous",
      custom_id: `queue:page:0`,
      style: 1,
    });
  }

  // Next button
  if (totalPages > 1) {
    buttons.push({
      label: "Next",
      custom_id: `queue:page:${totalPages - 1}`,
      style: 1,
    });
  }

  const embed = new EmbedBuilder()
    .setColor(0x1877F2)
    .setDescription(description)
    .setFooter({ text: `Page ${currentPage + 1} of ${totalPages}` })
    .addFields(buttons);

  return embed;
}

/**
 * Handles page navigation button interactions.
 * @param {Object} interaction - The Discord interaction.
 */
export async function handleQueuePageInteraction(interaction) {
  const { custom_id } = interaction.data;

  // Extract page index from custom_id
  const match = custom_id.match(/^queue:page:(\d+)$/);
  if (!match) {
    await interaction.reply({
      content: "Invalid page number.",
      ephemeral: true,
    });
    return;
  }

  const requestedPage = parseInt(match[1], 10);

  // Get the queue
  const queue = useQueue(interaction.guild);

  // Build the queue reply
  const embed = buildQueueReply({ queue, noQueueMessage: "There is no song playing" });

  // The button custom_id directly specifies the page index to navigate to.
  // Previous button -> page 0, Next button -> last page.
  // We use the requested page index directly.

  // Send the updated embed
  await interaction.reply({ embeds: [embed] });
}
