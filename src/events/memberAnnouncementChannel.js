const MEMBER_ANNOUNCEMENT_CHANNEL_ID = "1079103180853497967";

export function getMemberAnnouncementChannel(guild) {
  const channel = guild.channels.cache.get(MEMBER_ANNOUNCEMENT_CHANNEL_ID);
  if (channel?.guildId !== guild.id || typeof channel?.send !== "function") {
    return null;
  }
  return channel;
}
