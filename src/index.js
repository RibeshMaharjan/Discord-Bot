import { Player } from "discord-player";
import { Client, Events, GatewayIntentBits } from "discord.js";
import { getBotToken } from "./config.js";
import guildMemberAdd from "./events/guildMemberAdd.js";
import guildMemberRemove from "./events/guildMemberRemove.js";
import interactionCreate from "./events/interactionCreate.js";
import { loadCommands } from "./load-commands.js";
import { registerPlayerEvents } from "./music/player-events.js";
import { handleEventError } from "./utils/errorHandler.js";

const token = getBotToken();
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.MessageContent,
  ],
});

client.commands = await loadCommands();
client.player = new Player(client);

client.on(Events.InteractionCreate, interactionCreate);
client.on(Events.GuildMemberAdd, guildMemberAdd);
client.on(Events.GuildMemberRemove, guildMemberRemove);
client.on(Events.Error, (error) => handleEventError(error, "Discord client"));
registerPlayerEvents(client.player);

await client.login(token);
