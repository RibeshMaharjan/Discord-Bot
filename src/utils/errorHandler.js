import { DiscordjsErrorCodes } from "discord.js";
import { buildError, CommandError } from "./buildError.js";
import logger from "./logger.js";

const commandReasons = new Set(["CANCELLED", "BOT_PERMISSIONS", "PLAYBACK_FAILED", "ETIMEDOUT"]);
const warningCodes = new Set([
  "COMMAND_ERROR", "CANCELLED", "ERR_NO_RESULT", "InteractionNotReplied", "10062", "50001", "50007",
  "50013", "BOT_PERMISSIONS", "ETIMEDOUT",
]);

// Messages, stacks and subprocess output can contain credentials or signed URLs.
export function diagnostic(error) {
  if (error instanceof CommandError) {
    return { code: commandReasons.has(error.reason) ? error.reason : "COMMAND_ERROR" };
  }
  const { code } = buildError(error);
  if (code !== "UNEXPECTED_ERROR") return { code };
  const type = [TypeError, RangeError, SyntaxError, ReferenceError].find((kind) => error instanceof kind);
  const exitCode = Number.isInteger(error?.code) && error.code >= 0 && error.code <= 255 ? error.code : undefined;
  return { code, errorType: type?.name ?? "Error", exitCode };
}

export function errorLevel(code) {
  return warningCodes.has(code) ? "warn" : "error";
}

export async function handleLoginError(error, player) {
  const fields = { operation: "Discord login", ...diagnostic(error) };
  if (error?.code === DiscordjsErrorCodes.TokenInvalid) {
    logger.fatal(fields, "Discord login failed. Check that TOKEN is a valid bot token.");
  } else {
    logger.fatal(fields,
      "Discord login failed. Check your connection to Discord and confirm Server Members Intent is enabled."
    );
  }
  process.exitCode = 1;

  // Discord.js destroys the client when the connection fails.
  try {
    await player.destroy();
  } catch (cleanupError) {
    const details = diagnostic(cleanupError);
    logger[errorLevel(details.code)]({ operation: "Player cleanup", ...details }, "Operation failed");
  }
  return false;
}

export async function sendInteractionError(error, interaction) {
  const { message } = buildError(error);
  if (message === null) return;

  if (interaction.replied) {
    await interaction.followUp(message);
  } else if (interaction.deferred) {
    await interaction.editReply(message);
  } else {
    await interaction.reply(message);
  }
}
