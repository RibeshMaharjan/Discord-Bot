import { catchEvent } from "../utils/errorHandler.js";

const announceDeparture = catchEvent("Leave announcement", (channel, member) =>
  channel.send(`Member Left! ${member}`)
);
const sendGoodbye = catchEvent("Goodbye DM", async (member) => {
  await member.send("Byeeee!");
  console.log(`Sent goodbye message to ${member.displayName}`);
});

async function guildMemberRemove(member) {
  const CHANNEL_ID = "1079103180853497967";
  console.log(`Member Left! ${member}`);
  const channel = member.client.channels.cache.get(CHANNEL_ID);
  if (channel) {
    await Promise.all([announceDeparture(channel, member), sendGoodbye(member)]);
  } else {
    console.log("Channel not found");
  }
}

export default catchEvent("Guild member remove", guildMemberRemove);
