import { Player } from "discord-player";
import { Client, Events, GatewayIntentBits, Partials } from "discord.js";
import { loadAnnouncementSettings } from "./announcement-settings.js";
import { getBotToken } from "./config.js";
import guildCreate from "./events/guildCreate.js";
import guildMemberAdd from "./events/guildMemberAdd.js";
import guildMemberRemove from "./events/guildMemberRemove.js";
import interactionCreate from "./events/interactionCreate.js";
import { loadCommands } from "./load-commands.js";
import { registerPlayerEvents } from "./music/player-events.js";
import { catchAsync } from "./utils/catchAsync.js";
import { handleEventError, handleLoginError } from "./utils/errorHandler.js";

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

client.on(Events.InteractionCreate, interactionCreate);
client.on(Events.GuildCreate, (guild) => {
  // Defer guild creation processing until the client is ready so guilds
  // that already existed when the client started do not replay onboarding.
  if (client.isReady()) {
    return guildCreate(guild);
  }
});
client.on(Events.GuildMemberAdd, guildMemberAdd);
client.on(Events.GuildMemberRemove, guildMemberRemove);
client.on(Events.Error, (error) => handleEventError(error, "Discord client"));
registerPlayerEvents(client.player);

const login = catchAsync(
  () => client.login(token),
  (error) => handleLoginError(error, client.player)
);
await login();
