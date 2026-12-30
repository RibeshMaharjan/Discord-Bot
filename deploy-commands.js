import { REST } from "discord.js";
import { getCommandDeploymentConfig } from "./src/config.js";
import { deployCommands } from "./src/command-deployment.js";
import { loadCommands } from "./src/load-commands.js";

const { token, applicationId, guildId } = getCommandDeploymentConfig();
const commands = await loadCommands();
if (commands.size === 0) {
  throw new Error("No slash commands to register.");
}

await deployCommands(
  new REST().setToken(token),
  { applicationId, guildId },
  commands.map((command) => command.default.data.toJSON()),
  process.argv.slice(2)
);
