import { catchEvent } from "../utils/errorHandler.js";
import { canSendGuildMessage } from "./memberAnnouncementChannel.js";
import { ChannelType } from "discord.js";

const ANNOUNCEMENT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const SELECT_MENU_CUSTOM_ID = "setup:announcements";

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

function buildSelectMenuOptions(guild) {
  let channels = getSendableAnnouncementChannels(guild);

  // The system channel is a valid choice when the bot can send there.
  const systemChannel = guild.systemChannel;
  if (
    systemChannel &&
    ANNOUNCEMENT_CHANNEL_TYPES.includes(systemChannel.type) &&
    canSendGuildMessage(guild, systemChannel) &&
    !channels.some((channel) => channel.id === systemChannel.id)
  ) {
    channels.push(systemChannel);
  }

  channels.sort((a, b) => compareIds(a.id, b.id));
  return channels.map((channel) => ({
    label: channel.name,
    description: "Announcement channel",
    value: channel.id,
  }));
}

function buildOnboardingMessage(guild) {
  const options = buildSelectMenuOptions(guild);
  if (options.length === 0) {
    return {
      content:
        "Thanks for adding me! I could not find a channel where I can post member announcements. " +
        "Please configure one with /setup announcements in the server.",
    };
  }
  return {
    content:
      "Thanks for adding me! To choose where I post member join and leave announcements, " +
      "select a channel below.",
    components: [
      {
        type: 1, // ACTION_ROW
        components: [
          {
            type: 2, // SELECT_MENU
            custom_id: SELECT_MENU_CUSTOM_ID,
            name: "Select Announcement Channel",
            options,
          },
        ],
      },
    ],
  };
}

async function registerGuildCommands(guild) {
  try {
    const commands = [];
    for (const command of guild.client.commands.values()) {
      const data = command?.default?.data ?? command?.data;
      if (data) commands.push(data);
    }
    if (commands.length > 0) {
      await guild.commands.set(commands);
    }
  } catch (error) {
    console.error(`Failed to register commands for guild ${guild.id}:`, error?.message ?? error);
  }
}

async function guildCreate(guild) {
  const settings = guild.client.announcementSettings;
  if (settings.getChannelId(guild.id)) return;
  if (settings.isOnboarded(guild.id)) return;

  // Onboarding happens only once per server.
  await settings.setOnboarded(guild.id);

  // Register the slash commands for this guild automatically.
  await registerGuildCommands(guild);

  const message = buildOnboardingMessage(guild);

  // Prefer the system channel, then any sendable text or announcement channel.
  const systemChannel = guild.systemChannel;
  if (
    systemChannel &&
    ANNOUNCEMENT_CHANNEL_TYPES.includes(systemChannel.type) &&
    canSendGuildMessage(guild, systemChannel)
  ) {
    await systemChannel.send(message);
    return;
  }

  const sendableChannels = getSendableAnnouncementChannels(guild);
  if (sendableChannels.length > 0) {
    await sendableChannels[0].send(message);
    return;
  }

  // Fallback: DM the guild owner.
  const owner = guild.owner;
  if (owner?.user) {
    try {
      await owner.user.send(message);
    } catch (error) {
      console.error(`Failed to DM guild owner in guild ${guild.id}:`, error?.message ?? error);
    }
  }
}

export default catchEvent("Server setup prompt", guildCreate);
