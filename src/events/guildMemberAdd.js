import { getMemberAnnouncementChannel } from "./memberAnnouncementChannel.js";

async function announceJoin(channel, member) {
  return channel.send(`New Member Joined! ${member}`);
}

async function sendWelcome(member) {
  return member.send("Welcome To Our Server!");
}

export default async function guildMemberAdd(member) {
  const channel = getMemberAnnouncementChannel(member.guild);
  if (channel) {
    return Promise.allSettled([announceJoin(channel, member), sendWelcome(member)]);
  }
}
