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
  const discordId = /^[1-9]\d{0,19}$/;

  if (!applicationId || !discordId.test(applicationId)) {
    throw new Error("DISCORD_APPLICATION_ID must be a Discord ID.");
  }
  if (guildId !== undefined && !discordId.test(guildId)) {
    throw new Error("DISCORD_GUILD_ID must be a Discord ID.");
  }

  return { token: getBotToken(), applicationId, guildId };
}
