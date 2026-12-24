import { catchEvent } from "../utils/errorHandler.js";

const announceJoin = catchEvent("Join announcement", (channel, member) =>
  channel.send(`New Member Joined! ${member}`)
);
const sendWelcome = catchEvent("Welcome DM", (member) =>
  member.send("Welcome To Our Server!")
);

async function guildMemberAdd(member) {
  const CHANNEL_ID = "1079103180853497967";
  console.log(`New Member Joined! ${member}`);
  const channel = member.client.channels.cache.get(CHANNEL_ID);
  if (channel) {
    await Promise.all([announceJoin(channel, member), sendWelcome(member)]);
  } else {
    console.log("Channel not found");
  }
}

export default catchEvent("Guild member add", guildMemberAdd);
