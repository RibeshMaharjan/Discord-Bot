import { requireDiscordId } from "./utils/discordId.js";
import { config } from "dotenv";

config();

export function getBotToken() {
  const token = process.env.TOKEN?.trim();
  if (!token) throw new Error("TOKEN is required.");

  return token;
}

export function getCommandDeploymentConfig() {
  const applicationId = process.env.DISCORD_APPLICATION_ID?.trim();
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  requireDiscordId(applicationId, "DISCORD_APPLICATION_ID");
  if (guildId !== undefined) requireDiscordId(guildId, "DISCORD_GUILD_ID");

  return { token: getBotToken(), applicationId, guildId };
}
