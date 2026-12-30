import { useQueue } from "discord-player";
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

export async function enqueueYouTubeTrack(player, interaction, voiceChannel, streamUrl, metadata, deadline) {
  const result = await beforeYouTubeDeadline(deadline, () => player.search(streamUrl));
  if (result.isEmpty()) throw new CommandError("No audio stream found for this URL.");

  let queued = false;
  let startingPlayback = false;
  try {
    await beforeYouTubeDeadline(deadline, async (signal) => {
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
        const metadataMap = queue.metadata.customMetadata;
        metadataMap.set(streamUrl, metadata);
        try {
          queue.addTrack(result.tracks[0]);
          queued = true;
        } finally {
          // A failed add never emits the event that consumes this metadata.
          if (metadataMap.get(streamUrl) === metadata) metadataMap.delete(streamUrl);
        }

        if (!queue.isPlaying()) {
          startingPlayback = true;
          await queue.node.play(null);
          startingPlayback = false;
        }
      } finally {
        // An in-flight connection or playback start still owns the library's queue lock.
        queue.tasksQueue.release();
      }
    });
    return false;
  } catch (error) {
    if (queued && error instanceof YouTubeRequestTimeoutError) return startingPlayback;
    throw error;
  }
}
