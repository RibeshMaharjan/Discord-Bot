import { CommandError } from "../utils/buildError.js";

// Searches can outlive the queue, so cancellation belongs to the guild.
const sessions = new WeakMap();

export function playbackSignal(guild) {
  if (!sessions.has(guild)) sessions.set(guild, new AbortController());
  return sessions.get(guild).signal;
}

export function cancelPlayback(guild) {
  const session = sessions.get(guild);
  sessions.delete(guild);
  session?.abort(new CommandError("Playback request cancelled by /exit."));
}
