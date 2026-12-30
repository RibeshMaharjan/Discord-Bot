import { catchEvent } from "../utils/errorHandler.js";
import { getMemberAnnouncementChannel } from "./memberAnnouncementChannel.js";
import logger from "../utils/logger.js";

const announceJoin = catchEvent("Join announcement", (channel, member) =>
  channel.send(`New Member Joined! ${member}`)
);
const sendWelcome = catchEvent("Welcome DM", (member) =>
  member.send("Welcome To Our Server!")
);

async function guildMemberAdd(member) {
  logger.info("Guild member add", { member: member.user.tag });
  const channel = getMemberAnnouncementChannel(member.guild);
  if (channel) {
    await Promise.all([announceJoin(channel, member), sendWelcome(member)]);
  } else {
    logger.warn("Guild member add", { guildId: member.guild.id }, "Channel not found");
  }
}

export default catchEvent("Guild member add", guildMemberAdd);
