import logger from "../utils/logger.js";
import { diagnostic, errorLevel, sendInteractionError } from "../utils/errorHandler.js";
import { ChannelType, MessageFlags, PermissionsBitField } from "discord.js";
import { canSendGuildMessage } from "./memberAnnouncementChannel.js";
import { handleQueuePageInteraction, isQueuePageInteraction } from "../utils/queuePagination.js";
import { runWithRequestContext } from "../utils/request-context.js";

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

function resolveHandler(interaction) {
  if (interaction.customId === SELECT_MENU_CUSTOM_ID) {
    return { componentType: "ChannelSelect", handle: () => handleSelectMenu(interaction) };
  }

  if (isQueuePageInteraction(interaction)) {
    return { componentType: "Button", handle: () => handleQueuePageInteraction(interaction) };
  }

  if (!interaction.isChatInputCommand()) return;

  const command = interaction.client.commands.get(interaction.commandName);
  if (!command) return;

  return {
    commandName: command.default.data?.name ?? interaction.commandName,
    handle: () => command.default.execute({ interaction }),
  };
}

export default async function interactionCreate(interaction) {
  const startedAt = performance.now();
  const guildId = interaction.guildId ?? interaction.guild?.id;
  const playerLog = { guildId, open: true, failures: new Map() };
  let route;
  let handlerError;
  let failure;
  let replyFailure;

  try {
    route = resolveHandler(interaction);
    if (!route) return;
    return await runWithRequestContext({ playerLog }, route.handle);
  } catch (error) {
    handlerError = error;
    failure = diagnostic(error);
    try {
      await sendInteractionError(error, interaction);
    } catch (replyError) {
      replyFailure = diagnostic(replyError);
    }
  } finally {
    const durationMs = Math.round(performance.now() - startedAt);
    playerLog.open = false;
    let playerFailure;
    // Check after the error reply because a player event can arrive while Discord responds.
    if (playerLog.failures.size > 0) {
      const seen = new Set();
      for (let cause = handlerError; cause !== undefined && !seen.has(cause); cause = cause?.cause) {
        seen.add(cause);
        playerFailure ??= playerLog.failures.get(cause);
        playerLog.failures.delete(cause);
      }
    }
    for (const record of playerLog.failures.values()) logger.error(record, "Player failure");
    playerLog.failures.clear();

    if (route || failure) {
      const level = replyFailure && errorLevel(replyFailure.code) === "error"
        ? "error"
        : failure ? errorLevel(failure.code) : "info";
      logger[level]({
        event: "interaction.completed",
        interactionId: interaction.id,
        guildId,
        commandName: route?.commandName,
        componentType: route?.componentType,
        outcome: failure ? "failure" : "success",
        replyOutcome: interaction.replied === true ? "completed" : interaction.deferred === true ? "deferred" : "none",
        durationMs,
        errorCode: failure?.code,
        errorType: failure?.errorType,
        exitCode: failure?.exitCode,
        replyErrorCode: replyFailure?.code,
        queueId: playerFailure?.queueId,
        playerErrorCode: playerFailure?.code,
      }, "Interaction completed");
    }
  }
}
