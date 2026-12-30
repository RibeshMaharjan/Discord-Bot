const DISCORD_ID = /^[1-9]\d{0,19}$/;
const MAX_DISCORD_ID = 18_446_744_073_709_551_615n;

export function requireDiscordId(id, label) {
  if (typeof id !== "string" || !DISCORD_ID.test(id) || BigInt(id) > MAX_DISCORD_ID) {
    throw new TypeError(`${label} must be a Discord ID string.`);
  }
}
