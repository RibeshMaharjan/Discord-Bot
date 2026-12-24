import { catchEvent } from "../utils/errorHandler.js";
import { getMemberAnnouncementChannel } from "./memberAnnouncementChannel.js";

const announceDeparture = catchEvent("Leave announcement", (channel, member) =>
  channel.send(`Member Left! ${member}`)
);
const sendGoodbye = catchEvent("Goodbye DM", async (member) => {
  await member.send("Byeeee!");
  console.log(`Sent goodbye message to ${member.displayName}`);
});

async function guildMemberRemove(member) {
  console.log(`Member Left! ${member}`);
  const channel = getMemberAnnouncementChannel(member.guild);
  if (channel) {
    await Promise.all([announceDeparture(channel, member), sendGoodbye(member)]);
  } else {
    console.log("Channel not found");
  }
}

export default catchEvent("Guild member remove", guildMemberRemove);
