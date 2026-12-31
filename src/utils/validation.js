import { PermissionsBitField } from "discord.js";
import { CommandError } from "./buildError.js";

const RESERVED_PREFIX = /^(?:https?|ftp|file|data|ext|spotify|spsearch|soundcloud|scsearch|ytsearch|ytmsearch|amsearch|applemusic):/i;
const BARE_LINK = /^(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i;

export function requireSongSearchText(value) {
  const query = value.trim();
  if (!query) {
    throw new CommandError("Enter a song title to search for.");
  }

  // URL.canParse treats "Artist: Song" as a custom scheme. Extractor prefixes still take precedence.
  const candidate = query.startsWith("<") && query.endsWith(">") ? query.slice(1, -1).trim() : query;
  const titleWithColon = /^[\w+.-]+:\s+/.test(candidate);
  if (
    RESERVED_PREFIX.test(candidate) || BARE_LINK.test(candidate) || /^[\\/]{2}/.test(candidate) ||
    (!titleWithColon && (URL.canParse(candidate) || /^\w+:/.test(candidate)))
  ) {
    throw new CommandError("Enter a song title. Use the url or playlist option for YouTube links.");
  }
  return query;
}

function requireMemberVoiceChannel(interaction) {
  const voiceChannel = interaction.member?.voice?.channel;
  if (voiceChannel === null || voiceChannel === undefined) {
    throw new CommandError("You must be in a voice channel.");
  }
  return voiceChannel;
}

export function requirePlaybackVoiceChannel(interaction) {
  const voiceChannel = requireMemberVoiceChannel(interaction);
  const botMember = interaction.guild?.members?.me;
  const botChannelId = botMember?.voice?.channelId;
  if (
    botChannelId !== null &&
    botChannelId !== undefined &&
    botChannelId !== voiceChannel.id
  ) {
    throw new CommandError("I am already playing in a different voice channel!");
  }

  const permissions = botMember ? voiceChannel.permissionsFor(botMember) : null;
  if (!permissions?.has(PermissionsBitField.Flags.Connect)) {
    throw new CommandError("I do not have permission to join your voice channel!", "BOT_PERMISSIONS");
  }
  if (!permissions.has(PermissionsBitField.Flags.Speak)) {
    throw new CommandError("I do not have permission to speak in your voice channel!", "BOT_PERMISSIONS");
  }

  return voiceChannel;
}

export function requirePlaybackControlAccess(interaction) {
  const voiceChannel = requireMemberVoiceChannel(interaction);
  const botChannelId = interaction.guild?.members?.me?.voice?.channelId;
  if (botChannelId === null || botChannelId === undefined) {
    throw new CommandError("This server does not have an active voice session.");
  }
  if (botChannelId !== voiceChannel.id) {
    throw new CommandError("You must be in my voice channel to control playback.");
  }
}

export function requireQueue(queue, message) {
  if (queue === null || queue === undefined) {
    throw new CommandError(message);
  }
  return queue;
}

export function requireCurrentTrack(queue) {
  const track = queue.currentTrack;
  if (track === null || track === undefined) {
    throw new CommandError("No song is currently playing.");
  }
  return track;
}
