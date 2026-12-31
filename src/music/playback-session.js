import { CommandError } from "../utils/buildError.js";

// Searches can outlive the queue, so cancellation belongs to the guild.
const sessions = new WeakMap();
const playbackShutdown = new AbortController();

export function playbackSignal(guild) {
  if (!sessions.has(guild)) sessions.set(guild, new AbortController());
  return AbortSignal.any([sessions.get(guild).signal, playbackShutdown.signal]);
}

export function stopPlaybackRequests() {
  playbackShutdown.abort(new CommandError("Playback request cancelled because the bot is shutting down.", "CANCELLED"));
}

export function cancelPlayback(guild) {
  const session = sessions.get(guild);
  sessions.delete(guild);
  session?.abort(new CommandError("Playback request cancelled by /exit.", "CANCELLED"));
}
