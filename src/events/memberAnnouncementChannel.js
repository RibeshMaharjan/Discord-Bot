import logger from "../utils/logger.js";

export function canSendGuildMessage(guild, channel) {
  const botMember = guild.members.me;
  return Boolean(botMember) &&
    channel?.guildId === guild.id &&
    typeof channel.send === "function" &&
    channel.permissionsFor?.(botMember)?.has(["ViewChannel", "SendMessages"]) === true;
}

export function getMemberAnnouncementChannel(guild) {
  const channelId = guild.client.announcementSettings.getChannelId(guild.id);
  if (!channelId) return null;

  const channel = guild.channels.cache.get(channelId);
  if (canSendGuildMessage(guild, channel)) return channel;
  logger.warn({ guildId: guild.id, channelId }, "Configured announcement channel unavailable");
  return null;
}
