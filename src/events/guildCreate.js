import { catchEvent } from "../utils/errorHandler.js";
import { canSendGuildMessage } from "./memberAnnouncementChannel.js";
import { ActionRowBuilder, ChannelSelectMenuBuilder, ChannelType } from "discord.js";

const ANNOUNCEMENT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const SELECT_MENU_CUSTOM_ID = "setup:announcements";
const pendingOnboarding = new Set();

function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Channels where the bot can view and send messages and that are valid
// announcement channel types (text or announcement).
function getSendableAnnouncementChannels(guild) {
  const channels = [];
  for (const channel of guild.channels.cache.values()) {
    if (ANNOUNCEMENT_CHANNEL_TYPES.includes(channel.type) && canSendGuildMessage(guild, channel)) {
      channels.push(channel);
    }
  }
  channels.sort((a, b) => compareIds(a.id, b.id));
  return channels;
}

function buildOnboardingMessage() {
  const menu = new ChannelSelectMenuBuilder()
    .setCustomId(SELECT_MENU_CUSTOM_ID)
    .setPlaceholder("Select an announcement channel")
    .addChannelTypes(...ANNOUNCEMENT_CHANNEL_TYPES);

  return {
    content:
      "Thanks for adding me! To choose where I post member join and leave announcements, " +
      "select a channel below.",
    components: [new ActionRowBuilder().addComponents(menu).toJSON()],
  };
}

const registerGuildCommands = catchEvent("Guild command registration", async (guild) => {
  const commands = [];
  for (const command of guild.client.commands.values()) {
    const data = command?.default?.data ?? command?.data;
    if (data) commands.push(data);
  }
  if (commands.length > 0) {
    await guild.commands.set(commands);
  }
});

const sendOwnerDM = catchEvent("Guild owner DM", async (guild, message) => {
  const owner = await guild.fetchOwner();
  return owner.user.send(message);
});

const sendOnboardingPrompt = catchEvent("Server setup prompt", async (guild) => {
  const settings = guild.client.announcementSettings;
  if (settings.getChannelId(guild.id) || settings.isOnboarded(guild.id) || pendingOnboarding.has(guild.id)) {
    return;
  }

  // Reserve the attempt while the persistent flag is being written.
  pendingOnboarding.add(guild.id);
  try {
    await settings.setOnboarded(guild.id);

    // Prefer the system channel, then any sendable text or announcement channel.
    const systemChannel = guild.systemChannel;
    const target = ANNOUNCEMENT_CHANNEL_TYPES.includes(systemChannel?.type) && canSendGuildMessage(guild, systemChannel)
      ? systemChannel
      : getSendableAnnouncementChannels(guild)[0];
    if (target) {
      await target.send(buildOnboardingMessage());
      return;
    }

    // A channel selector needs guild context, so give the owner instructions by DM.
    await sendOwnerDM(guild, {
      content:
        "Thanks for adding me! I could not find a channel where I can post member announcements. " +
        "Please configure one with /setup announcements in the server.",
    });
  } finally {
    pendingOnboarding.delete(guild.id);
  }
});

export default async function guildCreate(guild) {
  await Promise.all([registerGuildCommands(guild), sendOnboardingPrompt(guild)]);
}
