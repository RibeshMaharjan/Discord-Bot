import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
} from "discord.js";

const MAX_DESCRIPTION_LENGTH = 4096;
const MAX_TITLE_LENGTH = 50;
const MAX_DURATION_LENGTH = 20;
export const EMPTY_QUEUE_MESSAGE = "There is no song playing";
const QUEUE_PAGE_PREFIX = "queue:page:";

function truncateText(text, maxLength) {
  if (text.length <= maxLength) return text;
  // Splitting a UTF-16 surrogate pair would leave an unmatched high surrogate before the ellipsis.
  return text.slice(0, maxLength - 3).replace(/[\uD800-\uDBFF]$/, "") + "...";
}

function buildPageButton(label, page, disabled) {
  return new ButtonBuilder()
    .setCustomId(QUEUE_PAGE_PREFIX + page)
    .setLabel(label)
    .setStyle(ButtonStyle.Primary)
    .setDisabled(disabled);
}

/**
 * Builds one page for the initial reply or a subsequent button update.
 * @param {object} options
 * @param {import("discord-player").GuildQueue | null} options.queue - The live queue, or null after playback ends.
 * @param {number} [options.page=0] - Zero-based page index.
 * @returns {{ embeds: EmbedBuilder[], components: ActionRowBuilder<ButtonBuilder>[] }} An empty component list clears stale buttons.
 */
export function buildQueueReply({ queue, page = 0 }) {
  const embed = new EmbedBuilder().setColor(0x1877F2);
  const tracks = queue?.tracks.data ?? [];
  const currentTrack = queue?.currentTrack;
  const currentSong = currentTrack
    ? truncateText(currentTrack.title, MAX_TITLE_LENGTH)
    : "No song is currently playing.";
  const currentDescription = `**Currently Playing:**\n${currentSong}`;

  if (tracks.length === 0) {
    embed.setDescription(currentTrack ? currentDescription : EMPTY_QUEUE_MESSAGE);
    return { embeds: [embed], components: [] };
  }

  // Discord counts headers, formatting and newlines toward the 4,096-character limit.
  // Measure complete rows to prevent overflow (issue #7).
  const header = `${currentDescription}\n\n**Queue:**`;
  const pages = [header];
  for (const [index, track] of tracks.entries()) {
    const duration = truncateText(track.duration, MAX_DURATION_LENGTH);
    const title = truncateText(track.title, MAX_TITLE_LENGTH);
    const line = `\n${index + 1}) [${duration}] ${title}`;
    const pageIndex = pages.length - 1;

    if (pages[pageIndex].length + line.length > MAX_DESCRIPTION_LENGTH) {
      pages.push(header + line);
    } else {
      pages[pageIndex] += line;
    }
  }

  const lastPage = pages.length - 1;
  // Tracks may have left the queue since Discord displayed the button.
  const selectedPage = Math.min(Math.max(0, page), lastPage);
  embed
    .setDescription(pages[selectedPage])
    .setFooter({ text: `Page ${selectedPage + 1} of ${pages.length}` });

  const components = lastPage > 0
    ? [new ActionRowBuilder().addComponents(
      buildPageButton("Previous", Math.max(0, selectedPage - 1), selectedPage === 0),
      buildPageButton("Next", Math.min(lastPage, selectedPage + 1), selectedPage === lastPage)
    )]
    : [];

  return { embeds: [embed], components };
}

export function isQueuePageInteraction(interaction) {
  return interaction.customId?.startsWith(QUEUE_PAGE_PREFIX) === true && interaction.isButton();
}

/**
 * Refreshes the shared message from the live queue so navigation reflects changes since the last click.
 * @param {import("discord.js").ButtonInteraction} interaction - A button matched by isQueuePageInteraction.
 * @returns {Promise<void>}
 */
export async function handleQueuePageInteraction(interaction) {
  const target = interaction.customId.slice(QUEUE_PAGE_PREFIX.length);
  const page = Number(target);
  if (!Number.isSafeInteger(page) || page < 0 || String(page) !== target) {
    await interaction.reply({
      content: "Invalid page number.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const { guildId } = interaction;
  if (guildId === null || guildId === undefined) {
    await interaction.reply({
      content: "This control must be used in a server.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const queue = interaction.client.player.queues.get(guildId);
  await interaction.update(buildQueueReply({ queue, page }));
}
