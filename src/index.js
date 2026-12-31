import { Player } from "discord-player";
import { Client, Events, GatewayIntentBits, Partials } from "discord.js";
import { loadAnnouncementSettings } from "./announcement-settings.js";
import { getBotToken } from "./config.js";
import guildCreate from "./events/guildCreate.js";
import guildMemberAdd from "./events/guildMemberAdd.js";
import guildMemberRemove from "./events/guildMemberRemove.js";
import interactionCreate from "./events/interactionCreate.js";
import { loadCommands } from "./load-commands.js";
import { stopPlaybackRequests } from "./music/playback-session.js";
import { registerPlayerEvents } from "./music/player-events.js";
import { createShutdown } from "./shutdown.js";
import { catchAsync } from "./utils/catchAsync.js";
import { diagnostic, errorLevel, handleLoginError } from "./utils/errorHandler.js";
import logger from "./utils/logger.js";

const connectionErrors = new Set(["ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND", "ETIMEDOUT"]);

async function initialize() {
  let operation = "Read required TOKEN";
  try {
    const token = getBotToken();
    operation = "Create Discord client";
    const client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildVoiceStates,
      ],
      // Discord.js needs a partial to emit departures for uncached members.
      partials: [Partials.GuildMember],
    });

    operation = "Load commands";
    client.commands = await loadCommands();
    operation = "Load announcement settings";
    client.announcementSettings = await loadAnnouncementSettings();
    operation = "Initialize player";
    client.player = new Player(client);
    return { token, client };
  } catch (error) {
    logger.fatal({ operation, ...diagnostic(error) }, "Bot initialization failed");
    process.exitCode = 1;
  }
}

const initialized = await initialize();
if (initialized) await start(initialized);

async function start({ client, token }) {
  const lifecycle = createShutdown({ client, player: client.player, stopPlaybackRequests });
  client.on(Events.InteractionCreate, lifecycle.track("Interaction handler", interactionCreate));
  const handleGuildCreate = lifecycle.track("Guild creation", async (guild) => {
    const results = await guildCreate(guild);
    logGuildFailures(guild.id, ["Guild command registration", "Server setup prompt"], results);
  });
  // Ignore guilds delivered during initial sync to avoid replaying onboarding.
  client.on(Events.GuildCreate, (guild) => {
    if (client.isReady()) return handleGuildCreate(guild);
  });
  client.on(Events.GuildMemberAdd, lifecycle.track("Member join", async (member) => {
    const results = await guildMemberAdd(member);
    logGuildFailures(member.guild.id, ["Join announcement", "Welcome DM"], results);
  }));
  client.on(Events.GuildMemberRemove, lifecycle.track("Member departure", async (member) => {
    const results = await guildMemberRemove(member);
    logGuildFailures(member.guild.id, ["Leave announcement", "Goodbye DM"], results);
  }));
  const gatewayFailures = new WeakSet();
  function logGatewayFailure(error, shardId) {
    if (lifecycle.isShuttingDown()) return;
    if (typeof error === "object" && error !== null) {
      if (gatewayFailures.has(error)) return;
      gatewayFailures.add(error);
    }
    const details = diagnostic(error);
    const isShardFailure = shardId !== undefined;
    const level = isShardFailure || connectionErrors.has(details.code) ? "warn" : errorLevel(details.code);
    const operation = isShardFailure ? "Shard connection" : "Discord client";
    logger[level]({ operation, shardId, ...details }, "Operation failed");
  }
  client.on(Events.Error, (error) => logGatewayFailure(error));
  client.once(Events.ClientReady, () => {
    if (!lifecycle.isShuttingDown()) logger.info("Discord client ready");
  });
  client.on(Events.ShardError, logGatewayFailure);
  client.on(Events.ShardDisconnect, (event, shardId) => {
    if (!lifecycle.isShuttingDown()) {
      logger.warn({ shardId, code: Number.isInteger(event.code) ? event.code : undefined }, "Shard disconnected");
    }
  });
  client.on(Events.ShardReconnecting, (shardId) => {
    if (!lifecycle.isShuttingDown()) logger.warn({ shardId }, "Shard reconnecting");
  });
  client.on(Events.ShardResume, (shardId) => {
    if (!lifecycle.isShuttingDown()) logger.debug({ shardId }, "Shard resumed");
  });
  registerPlayerEvents(client.player);

  process.on("SIGTERM", lifecycle.shutdown);
  process.on("SIGINT", lifecycle.shutdown);

  const login = catchAsync(
    () => client.login(token),
    (error) => {
      if (!lifecycle.isShuttingDown()) {
        return handleLoginError(error, { destroy: lifecycle.destroyPlayer });
      }
    }
  );
  // Discord.js can still open sockets while login is pending.
  await lifecycle.track("Discord login", login)();
}

function logGuildFailures(id, operations, results = []) {
  const guildId = typeof id === "string" && /^[1-9]\d{0,19}$/.test(id) ? id : undefined;
  for (const [index, result] of results.entries()) {
    if (result.status === "rejected") {
      const details = diagnostic(result.reason);
      logger[errorLevel(details.code)]({ operation: operations[index], guildId, ...details }, "Operation failed");
    }
  }
}
