import { buildError } from "./buildError.js";
import { catchAsync } from "./catchAsync.js";

function logError(operation, code) {
  console.error(`${operation} failed (${code}).`);
}

export function handleEventError(error, operation) {
  const { code } = buildError(error);
  if (code === "50007") {
    console.error(`${operation} could not deliver a DM (${code}).`);
    return;
  }
  logError(operation, code);
}

export function catchEvent(operation, handler) {
  return catchAsync(handler, (error) => handleEventError(error, operation));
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
