export default function guildMemberAdd(member) {
  const CHANNEL_ID = "1079103180853497967";
  console.log(`New Member Joined! ${member}`);
  const channel = member.client.channels.cache.get(CHANNEL_ID);
  if (channel) {
    channel.send(`New Member Joined! ${member}`);
    member.send("Welcome To Our Server!");
  } else {
    console.log("Channel not found");
  }
}
