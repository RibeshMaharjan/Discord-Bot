import { catchEvent } from "../utils/errorHandler.js";
import { getMemberAnnouncementChannel } from "./memberAnnouncementChannel.js";
import logger from "../utils/logger.js";

const announceDeparture = catchEvent("Leave announcement", (channel, member) =>
  channel.send(`Member Left! ${member}`)
);
const sendGoodbye = catchEvent("Goodbye DM", async (member) => {
  await member.send("Byeeee!");
});

async function guildMemberRemove(member) {
  logger.info({ member: member.user?.tag }, "Guild member remove");
  const channel = getMemberAnnouncementChannel(member.guild);
  if (channel) {
    await Promise.all([announceDeparture(channel, member), sendGoodbye(member)]);
  } else {
    logger.warn({ guildId: member.guild.id }, "Guild member remove: channel not found");
  }
}

export default catchEvent("Guild member remove", guildMemberRemove);
