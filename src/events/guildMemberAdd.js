import { catchEvent } from "../utils/errorHandler.js";
import { getMemberAnnouncementChannel } from "./memberAnnouncementChannel.js";

const announceJoin = catchEvent("Join announcement", (channel, member) =>
  channel.send(`New Member Joined! ${member}`)
);
const sendWelcome = catchEvent("Welcome DM", (member) =>
  member.send("Welcome To Our Server!")
);

async function guildMemberAdd(member) {
  console.log(`New Member Joined! ${member}`);
  const channel = getMemberAnnouncementChannel(member.guild);
  if (channel) {
    await Promise.all([announceJoin(channel, member), sendWelcome(member)]);
  } else {
    console.log("Channel not found");
  }
}

export default catchEvent("Guild member add", guildMemberAdd);
