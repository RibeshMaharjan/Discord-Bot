import { REST } from "discord.js";
import { getCommandDeploymentConfig } from "./src/config.js";
import { deployCommands, DeploymentUsageError, GuildSyncError } from "./src/command-deployment.js";
import { loadCommands } from "./src/load-commands.js";
import { diagnostic, errorLevel } from "./src/utils/errorHandler.js";
import logger from "./src/utils/logger.js";

const configOperation = "Check TOKEN and Discord deployment IDs";
let operation = configOperation;
try {
  const { token, applicationId, guildId } = getCommandDeploymentConfig();
  operation = "Load slash commands";
  const commands = await loadCommands();
  if (commands.size === 0) {
    throw new Error("No slash commands to register.");
  }

  const definitions = commands.map((command) => command.default.data.toJSON());
  operation = "Deploy slash commands";
  await deployCommands(
    new REST().setToken(token),
    { applicationId, guildId },
    definitions,
    process.argv.slice(2)
  );
} catch (error) {
  process.exitCode = 1;
  if (operation === configOperation) {
    logger.fatal({ operation, ...diagnostic(error) }, "Command deployment configuration failed");
  } else if (error instanceof DeploymentUsageError) {
    logger.warn("Invalid deployment arguments. Use --sync-guilds <id,id,...> or no arguments.");
  } else if (error instanceof GuildSyncError) {
    for (const { guildId, error: reason } of error.errors) {
      const details = diagnostic(reason);
      logger[errorLevel(details.code)]({ operation: "Guild command sync", guildId, ...details }, "Operation failed");
    }
  } else {
    const details = diagnostic(error);
    logger[errorLevel(details.code)]({ operation, ...details }, "Operation failed");
  }
}
