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
import { handleEventError, handleLoginError } from "./utils/errorHandler.js";
import logger from "./utils/logger.js";

const token = getBotToken();
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
  ],
  // Discord.js needs a partial to emit departures for uncached members.
  partials: [Partials.GuildMember],
});

client.commands = await loadCommands();
client.announcementSettings = await loadAnnouncementSettings();
client.player = new Player(client);

logger.info({ tokenLength: token.length }, "Bot startup");

const lifecycle = createShutdown({ client, player: client.player, stopPlaybackRequests });
client.on(Events.InteractionCreate, lifecycle.track("Interaction handler", interactionCreate));
const handleGuildCreate = lifecycle.track("Guild creation", guildCreate);
client.on(Events.GuildCreate, (guild) => {
  // Defer guild creation processing until the client is ready so guilds
  // that already existed when the client started do not replay onboarding.
  if (client.isReady()) {
    return handleGuildCreate(guild);
  }
});
client.on(Events.GuildMemberAdd, lifecycle.track("Member join", guildMemberAdd));
client.on(Events.GuildMemberRemove, lifecycle.track("Member departure", guildMemberRemove));
client.on(Events.Error, (error) => handleEventError(error, "Discord client"));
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
const loggedIn = await lifecycle.track("Discord login", login)();

if (loggedIn && !lifecycle.isShuttingDown()) {
  logger.info("Bot login complete");
}
