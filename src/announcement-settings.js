import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_SETTINGS_PATH = new URL("../data/announcement-channels.json", import.meta.url);
const DISCORD_ID = /^[1-9]\d{0,19}$/;
const MAX_DISCORD_ID = 18_446_744_073_709_551_615n;

function requireDiscordId(id, label) {
  if (typeof id !== "string" || !DISCORD_ID.test(id) || BigInt(id) > MAX_DISCORD_ID) {
    throw new TypeError(`${label} must be a Discord ID string.`);
  }
}

function toEntry(value, guildId) {
  if (typeof value === "string") {
    // Legacy flat storage: guild id -> channel id.
    return { channelId: value, onboarded: false };
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`Stored settings for guild ${guildId} must be an object.`);
  }
  if ("channelId" in value) {
    requireDiscordId(value.channelId, `Stored channel ID for guild ${guildId}`);
  }
  if ("onboarded" in value && typeof value.onboarded !== "boolean") {
    throw new TypeError(`Stored onboarded flag for guild ${guildId} must be a boolean.`);
  }
  return { channelId: value.channelId, onboarded: Boolean(value.onboarded) };
}

async function readChannelIds(path) {
  let contents;
  try {
    contents = await readFile(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return new Map();
    throw error;
  }

  const settings = JSON.parse(contents);
  if (settings === null || typeof settings !== "object" || Array.isArray(settings)) {
    throw new TypeError("Announcement channel settings must be an object.");
  }
  const entries = new Map();
  for (const [guildId, value] of Object.entries(settings)) {
    requireDiscordId(guildId, "Stored guild ID");
    entries.set(guildId, toEntry(value, guildId));
  }
  return entries;
}

async function writeChannelIds(path, entries) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });

  const temporaryPath = join(directory, `.announcement-channels-${randomUUID()}.tmp`);
  const file = await open(temporaryPath, "wx", 0o600);
  try {
    try {
      await file.writeFile(`${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporaryPath, path);
  } catch (error) {
    try {
      await unlink(temporaryPath);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Could not save settings or remove the temporary file.");
    }
    throw error;
  }
}

export async function loadAnnouncementSettings(path = DEFAULT_SETTINGS_PATH) {
  const settingsPath = path instanceof URL ? fileURLToPath(path) : resolve(path);
  let entries = await readChannelIds(settingsPath);
  let pendingWrite = Promise.resolve();

  return {
    getChannelId(guildId) {
      requireDiscordId(guildId, "Guild ID");
      return entries.get(guildId)?.channelId;
    },

    async setChannelId(guildId, channelId) {
      requireDiscordId(guildId, "Guild ID");
      requireDiscordId(channelId, "Channel ID");

      const write = async () => {
        const next = new Map(entries);
        const existing = next.get(guildId);
        const entry = existing ? { ...existing } : { channelId: undefined, onboarded: false };
        entry.channelId = channelId;
        next.set(guildId, entry);
        await writeChannelIds(settingsPath, next);
        entries = next;
      };

      // A failed write rejects its caller while allowing the next update to use the last saved settings.
      pendingWrite = pendingWrite.then(write, write);
      await pendingWrite;
    },

    isOnboarded(guildId) {
      requireDiscordId(guildId, "Guild ID");
      return Boolean(entries.get(guildId)?.onboarded);
    },

    async setOnboarded(guildId) {
      requireDiscordId(guildId, "Guild ID");

      const write = async () => {
        const next = new Map(entries);
        const existing = next.get(guildId);
        const entry = existing ? { ...existing } : { channelId: undefined, onboarded: false };
        entry.onboarded = true;
        next.set(guildId, entry);
        await writeChannelIds(settingsPath, next);
        entries = next;
      };

      pendingWrite = pendingWrite.then(write, write);
      await pendingWrite;
    },
  };
}
