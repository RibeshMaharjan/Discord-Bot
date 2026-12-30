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
  logger.info("Guild member remove", { member: member.user.tag });
  const channel = getMemberAnnouncementChannel(member.guild);
  if (channel) {
    await Promise.all([announceDeparture(channel, member), sendGoodbye(member)]);
  } else {
    logger.warn("Guild member remove", { guildId: member.guild.id }, "Channel not found");
  }
}

export default catchEvent("Guild member remove", guildMemberRemove);
