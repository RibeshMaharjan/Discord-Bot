import { catchAsync } from "../utils/catchAsync.js";
import { handleInteractionError } from "../utils/errorHandler.js";
import { ChannelType, MessageFlags, PermissionsBitField } from "discord.js";
import { canSendGuildMessage } from "./memberAnnouncementChannel.js";
import { handleQueuePageInteraction, isQueuePageInteraction } from "../utils/queuePagination.js";

const ANNOUNCEMENT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const SELECT_MENU_CUSTOM_ID = "setup:announcements";

async function handleSelectMenu(interaction) {
  const guild = interaction.guild;
  if (guild === null || guild === undefined) {
    await interaction.reply({
      content: "This selection must be used in a server.",
      ephemeral: true,
    });
    return;
  }

  if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)) {
    await interaction.reply({
      content: "You need the Manage Server permission to choose the announcement channel.",
      ephemeral: true,
    });
    return;
  }

  const selectedValue = interaction.values?.[0];
  if (!selectedValue) {
    await interaction.reply({
      content: "No channel was selected.",
      ephemeral: true,
    });
    return;
  }

  const channel = guild.channels.cache.get(selectedValue);
  if (!channel) {
    await interaction.reply({
      content: "The selected channel no longer exists.",
      ephemeral: true,
    });
    return;
  }

  if (!ANNOUNCEMENT_CHANNEL_TYPES.includes(channel?.type)) {
    await interaction.reply({
      content: "The selected channel is not a text or announcement channel.",
      ephemeral: true,
    });
    return;
  }

  if (!canSendGuildMessage(guild, channel)) {
    await interaction.reply({
      content: "I don't have permission to send messages in that channel.",
      ephemeral: true,
    });
    return;
  }

  // Settings writes can wait for earlier saves and a disk sync.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await interaction.client.announcementSettings.setChannelId(guild.id, channel.id);
  await interaction.editReply(`Member announcements will now be posted in <#${channel.id}>.`);
}

async function interactionCreate(interaction) {
  // Handle the onboarding select menu (channel selection).
  if (interaction.customId === SELECT_MENU_CUSTOM_ID) {
    await handleSelectMenu(interaction);
    return;
  }

  if (isQueuePageInteraction(interaction)) {
    await handleQueuePageInteraction(interaction);
    return;
  }

  if (!interaction.isChatInputCommand()) return;

  const command = interaction.client.commands.get(interaction.commandName);

  if (!command) return;

  return command.default.execute({ interaction });
}

export default catchAsync(interactionCreate, handleInteractionError);
