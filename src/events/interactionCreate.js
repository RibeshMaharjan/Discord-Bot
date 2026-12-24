import { catchAsync } from "../utils/catchAsync.js";
import { handleInteractionError } from "../utils/errorHandler.js";

async function interactionCreate(interaction) {
  if (!interaction.isChatInputCommand()) return;

  const command = interaction.client.commands.get(interaction.commandName);

  if (!command) return;

  return command.default.execute({ interaction });
}

export default catchAsync(interactionCreate, handleInteractionError);
