import { getMemberAnnouncementChannel } from "./memberAnnouncementChannel.js";

async function announceDeparture(channel, member) {
  return channel.send(`Member Left! ${member}`);
}

async function sendGoodbye(member) {
  return member.send("Byeeee!");
}

export default async function guildMemberRemove(member) {
  const channel = getMemberAnnouncementChannel(member.guild);
  if (channel) {
    return Promise.allSettled([announceDeparture(channel, member), sendGoodbye(member)]);
  }
}
