import { GuildQueueEvent, useQueue } from "discord-player";
import { CommandError } from "../utils/buildError.js";
import { handleEventError } from "../utils/errorHandler.js";
import { requirePlaybackVoiceChannel } from "../utils/validation.js";

export class YouTubeRequestTimeoutError extends CommandError {
  constructor() {
    super("YouTube request timed out. Please try again.");
  }
}

export async function beforeYouTubeDeadline(deadline, operation) {
  const remaining = deadline - performance.now();
  if (remaining <= 0) throw new YouTubeRequestTimeoutError();

  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new YouTubeRequestTimeoutError();
      reject(error);
      controller.abort(error);
    }, Math.ceil(remaining));
  });
  try {
    const result = await Promise.race([
      timeout,
      (async () => {
        try {
          return await operation(controller.signal);
        } catch (error) {
          if (controller.signal.aborted && error !== controller.signal.reason) {
            handleEventError(error, "Late YouTube playback operation");
          }
          throw error;
        }
      })(),
    ]);
    if (performance.now() >= deadline) throw new YouTubeRequestTimeoutError();
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export async function enqueueYouTubeTrack(player, interaction, voiceChannel, streamUrl, metadata, deadline, session) {
  const result = await beforeYouTubeDeadline(deadline, () => player.search(streamUrl));
  if (result.isEmpty()) throw new CommandError("No audio stream found for this URL.");

  return enqueueSearchResult(player, interaction, voiceChannel, result, { streamUrl, metadata, deadline, session });
}

// Searches and YouTube requests must both recheck voice access while holding the queue lock.
export async function enqueueSearchResult(player, interaction, voiceChannel, result, options = {}) {
  const { streamUrl, metadata, deadline = Infinity } = options;
  let queued = false;
  let startingPlayback = false;

  async function enqueue(timeoutSignal) {
    const signal = options.session ? AbortSignal.any([options.session, timeoutSignal]) : timeoutSignal;
    signal.throwIfAborted();
    const queue = useQueue(interaction.guild) ?? player.nodes.create(interaction.guild, {
      metadata: { channel: interaction.channel, customMetadata: new Map() },
    });
    const entry = queue.tasksQueue.acquire({ signal });
    try {
      await entry.getTask();
    } catch (error) {
      signal.throwIfAborted();
      throw error;
    }

    try {
      function requireActiveRequest() {
        signal.throwIfAborted();
        if (performance.now() >= deadline) throw new YouTubeRequestTimeoutError();
        if (queue.deleted || useQueue(interaction.guild) !== queue) {
          throw new CommandError("Playback queue is no longer available.");
        }
        if (requirePlaybackVoiceChannel(interaction).id !== voiceChannel.id) {
          throw new CommandError("Your voice channel changed. Please try again.");
        }
        if (queue.channel && queue.channel.id !== voiceChannel.id) {
          throw new CommandError("I am already playing in a different voice channel!");
        }
      }

      requireActiveRequest();
      if (!queue.channel) {
        // Discord Player reuses the connection timeout for later playback and reconnects.
        await queue.connect(voiceChannel);
      }

      // The connect call can finish after the reply. Guard the synchronous queue mutation.
      requireActiveRequest();
      const selection = result.playlist ?? result.tracks[0];
      const metadataMap = metadata ? queue.metadata.customMetadata : null;
      metadataMap?.set(streamUrl, metadata);
      try {
        queue.addTrack(selection);
        queued = true;
      } finally {
        // A failed add never emits the event that consumes this metadata.
        if (metadataMap && metadataMap.get(streamUrl) === metadata) metadataMap.delete(streamUrl);
      }

      if (!queue.isPlaying()) {
        startingPlayback = true;
        const addedTracks = result.playlist ? result.playlist.tracks : [selection];
        let startupFailed = false;
        // Discord Player emits stream failures even when play() resolves.
        function onStreamError(failedQueue, _error, track) {
          if (failedQueue === queue && addedTracks.includes(track)) startupFailed = true;
        }
        function onQueueError(failedQueue, error) {
          onStreamError(failedQueue, error, failedQueue.currentTrack);
        }
        function removeStartupListeners() {
          player.events.off(GuildQueueEvent.PlayerError, onStreamError);
          player.events.off(GuildQueueEvent.Error, onQueueError);
          signal.removeEventListener("abort", removeStartupListeners);
        }

        player.events.on(GuildQueueEvent.PlayerError, onStreamError);
        player.events.on(GuildQueueEvent.Error, onQueueError);
        signal.addEventListener("abort", removeStartupListeners, { once: true });
        try {
          await queue.node.play(null);
          options.session?.throwIfAborted();
          if (startupFailed) throw new CommandError("Could not start playback for this track.");
        } finally {
          removeStartupListeners();
          startingPlayback = false;
        }
      }
    } finally {
      // An in-flight connection or playback start still owns the library's queue lock.
      queue.tasksQueue.release();
    }
  }

  if (deadline === Infinity) return enqueue(new AbortController().signal);
  try {
    await beforeYouTubeDeadline(deadline, enqueue);

    return false;
  } catch (error) {
    if (queued && error instanceof YouTubeRequestTimeoutError) return startingPlayback;
    throw error;
  }
}
