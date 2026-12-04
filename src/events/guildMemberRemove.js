export default async function guildMemberRemove(member) {
  const CHANNEL_ID = "1079103180853497967";
  console.log(`Member Left! ${member}`);
  const channel = member.client.channels.cache.get(CHANNEL_ID);
  if (channel) {
    channel.send(`Member Left! ${member}`);
    try {
      await member.send(`Byeeee!`);
      console.log(`Sent goodbye message to ${member.displayName}`);
    } catch (error) {
      if (error.code === 50007) {
        console.error(
          `Cannot send messages to ${member.displayName}:`,
          error.message
        );
      } else {
        console.error(
          `Failed to send message to ${member.displayName}:`,
          error
        );
      }
    }
  } else {
    console.log("Channel not found");
  }
}
