import { readdirSync } from "node:fs";
import { Collection } from "discord.js";

export async function loadCommands() {
  const commands = new Collection();
  const directory = new URL("./commands/", import.meta.url);
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((file) => file.isFile() && file.name.endsWith(".js"));

  for (const file of files) {
    const command = await import(new URL(encodeURIComponent(file.name), directory));
    const { data, execute } = command.default ?? {};
    if (!data?.name || typeof data.toJSON !== "function" || typeof execute !== "function") {
      throw new Error(`Invalid command module: ${file.name}`);
    }
    if (commands.has(data.name)) {
      throw new Error(`Duplicate command name: ${data.name}`);
    }

    commands.set(data.name, command);
  }

  return commands;
}
