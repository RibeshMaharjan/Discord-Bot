import { ApplicationCommandType, Routes } from "discord.js";
import { isDeepStrictEqual } from "node:util";
import { requireDiscordId } from "./utils/discordId.js";
import logger from "./utils/logger.js";

export class DeploymentUsageError extends Error {}

export class GuildSyncError extends AggregateError {
  constructor(failures) {
    super(failures, "One or more guilds failed to sync.");
  }
}

function syncTargets(args) {
  if (args.length !== 2 || args[0] !== "--sync-guilds") {
    throw new DeploymentUsageError("Expected --sync-guilds <id,id,...> or no arguments.");
  }
  const ids = new Set(args[1].split(","));
  for (const id of ids) {
    try {
      requireDiscordId(id, "Sync guild ID");
    } catch (error) {
      throw new DeploymentUsageError("Sync guild ID must be a Discord ID string.", { cause: error });
    }
  }
  return ids;
}

// Guild edits omit global-only fields. Explicit defaults also clear obsolete options and restrictions.
function guildFields(command) {
  return {
    description: command.description,
    options: command.options ?? [],
    default_member_permissions: command.default_member_permissions ?? null,
    nsfw: command.nsfw ?? false,
  };
}

export async function deployCommands(rest, { applicationId, guildId }, definitions, args) {
  if (args.length === 0) {
    const route = guildId
      ? Routes.applicationGuildCommands(applicationId, guildId)
      : Routes.applicationCommands(applicationId);
    await rest.put(route, { body: definitions });
    logger.info({ applicationId, guildId, commands: definitions.length }, "Command deployment");
    return;
  }

  // Compare exactly what the builders serialize, excluding undefined properties.
  const byName = new Map(definitions.map((command) => [
    command.name, JSON.parse(JSON.stringify(guildFields(command))),
  ]));
  const failures = [];
  for (const id of syncTargets(args)) {
    try {
      const existing = await rest.get(Routes.applicationGuildCommands(applicationId, id));
      let updated = 0;
      for (const command of existing) {
        if (command.type !== ApplicationCommandType.ChatInput) continue;
        const body = byName.get(command.name);
        if (!body || isDeepStrictEqual(guildFields(command), body)) continue;
        requireDiscordId(command.id, "Command ID");
        await rest.patch(Routes.applicationGuildCommand(applicationId, id, command.id), { body });
        updated++;
      }
      logger.info({ guildId: id, updated }, "Guild slash commands updated");
    } catch (error) {
      failures.push({ guildId: id, error });
    }
  }
  if (failures.length > 0) throw new GuildSyncError(failures);
}
