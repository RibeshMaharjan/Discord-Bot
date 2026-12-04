export default async function interactionCreate(interaction) {
  if (!interaction.isChatInputCommand()) return;

  const command = interaction.client.commands.get(interaction.commandName);

  if (!command) return;

  try {
    await command.default.execute({ interaction });
  } catch (err) {
    console.error(err);
    await interaction.reply("An error occured while executing that command.");
  }
}
