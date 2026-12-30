import { DiscordjsErrorCodes } from "discord.js";
import { buildError } from "./buildError.js";
import { catchAsync } from "./catchAsync.js";
import logger from "./logger.js";

function logError(operation, code) {
  logger.error({ code }, `${operation} failed (${code}).`);
}

export function handleEventError(error, operation) {
  const { code } = buildError(error);
  if (code === "50007") {
    logger.error({ code }, `${operation} could not deliver a DM (${code}).`);
    return;
  }
  logError(operation, code);
}

export function catchEvent(operation, handler) {
  return catchAsync(handler, (error) => handleEventError(error, operation));
}

export async function handleLoginError(error, player) {
  // Login errors can contain request details. Report only fixed guidance.
  if (error?.code === DiscordjsErrorCodes.TokenInvalid) {
    logger.error("Discord login failed. Check that TOKEN is a valid bot token.");
  } else {
    logger.error(
      "Discord login failed. Check your connection to Discord and confirm Server Members Intent is enabled."
    );
  }
  process.exitCode = 1;

  // Discord.js destroys the client when the connection fails.
  await player.destroy().catch((cleanupError) => {
    handleEventError(cleanupError, "Player cleanup");
  });
  return false;
}

export async function handleInteractionError(error, interaction) {
  const { code, message } = buildError(error);
  logError("Slash command", code);
  if (message === null) return;

  try {
    if (interaction.replied) {
      await interaction.followUp(message);
    } else if (interaction.deferred) {
      await interaction.editReply(message);
    } else {
      await interaction.reply(message);
    }
  } catch (replyError) {
    logError("Slash command error response", buildError(replyError).code);
  }
}
