import { REST, Routes } from "discord.js";
import { getCommandDeploymentConfig } from "./src/config.js";
import { loadCommands } from "./src/load-commands.js";

const { token, applicationId, guildId } = getCommandDeploymentConfig();
const commands = await loadCommands();
if (commands.size === 0) {
  throw new Error("No slash commands to register.");
}

const route = guildId
  ? Routes.applicationGuildCommands(applicationId, guildId)
  : Routes.applicationCommands(applicationId);
const rest = new REST().setToken(token);

await rest.put(route, {
  body: commands.map((command) => command.default.data.toJSON()),
});
console.log(`Registered ${commands.size} slash commands.`);
