import { GuildQueueEvent } from "discord-player";
import { EmbedBuilder } from "discord.js";
import { diagnostic, errorLevel } from "../utils/errorHandler.js";
import logger from "../utils/logger.js";
import { getRequestContext } from "../utils/request-context.js";

const activeStartups = new WeakMap();
const seenPlayerErrors = new WeakSet();

function isNewPlayerError(error) {
  if ((typeof error === "object" && error !== null) || typeof error === "function") {
    if (seenPlayerErrors.has(error)) return false;
    seenPlayerErrors.add(error);
  }
  return true;
}

export async function observePlaybackOperation(operation, signal) {
  try {
    return await operation(signal);
  } catch (error) {
    // A deadline can settle the command before the underlying operation fails.
    if (signal.aborted && error !== signal.reason && isNewPlayerError(error)) {
      const details = diagnostic(error);
      logger[errorLevel(details.code)]({ operation: "Late YouTube playback", ...details }, "Player failure");
    }
    throw error;
  }
}

export function watchPlaybackStartup(player, queue, tracks, signal) {
  const { events } = player;
  const startup = { tracks, playerLog: getRequestContext()?.playerLog, failure: undefined, stop };
  activeStartups.set(queue, startup);

  // Player events can originate outside the interaction's async context.
  function onStreamError(failedQueue, error, track) {
    if (failedQueue === queue && tracks.includes(track)) startup.failure = { cause: error };
  }

  function onQueueError(failedQueue, error) {
    onStreamError(failedQueue, error, failedQueue.currentTrack);
  }

  function stop() {
    events.off(GuildQueueEvent.PlayerError, onStreamError);
    events.off(GuildQueueEvent.Error, onQueueError);
    signal.removeEventListener("abort", stop);
    if (activeStartups.get(queue) === startup) activeStartups.delete(queue);
  }

  events.on(GuildQueueEvent.PlayerError, onStreamError);
  events.on(GuildQueueEvent.Error, onQueueError);
  signal.addEventListener("abort", stop, { once: true });
  return startup;
}

function queueError(queue, error, operation) {
  return { operation, guildId: queue.guild?.id, queueId: queue.id, ...diagnostic(error) };
}

function addTrackMetadata(queue, track) {
  const metadataMap = queue.metadata.customMetadata;

  if (metadataMap && metadataMap.has(track.url)) {
    const trackMetadata = metadataMap.get(track.url);

    track.title = trackMetadata.title;
    track.thumbnail = trackMetadata.thumbnail;
    track.duration = trackMetadata.duration;
    track.requestedBy = trackMetadata.requestedBy;

    // Remove metadata after assigning to avoid memory leaks
    metadataMap.delete(track.url);
  }
}

async function sendPlaybackNotification(queue, track, prefix, operation) {
  try {
    const { channel } = queue.metadata;

    const embed = new EmbedBuilder()
      .setDescription(`${prefix} **[${track.title}]**`)
      .setThumbnail(track.thumbnail || null)
      .setFooter({ text: `Duration: ${track.duration}` });

    await channel.send({ embeds: [embed] });
  } catch (error) {
    const record = queueError(queue, error, operation);
    logger[errorLevel(record.code)](record, "Operation failed");
  }
}

export function registerPlayerEvents(player) {
  const { events } = player;

  function onPlayerError(queue, error, operation, track) {
    // The player can emit the same error through both listeners.
    if (!isNewPlayerError(error)) return;
    const record = queueError(queue, error, operation);
    const startup = activeStartups.get(queue);
    const playerLog = startup?.tracks.includes(track) && startup.playerLog
      ? startup.playerLog
      : getRequestContext()?.playerLog;
    if (playerLog?.open && record.guildId !== undefined && record.guildId === playerLog.guildId) {
      // Let the dispatcher fold in an error that also caused the interaction to fail.
      playerLog.failures.set(error, record);
    } else {
      logger.error(record, "Player failure");
    }
  }

  events.on(GuildQueueEvent.Error, (queue, error) => onPlayerError(queue, error, "Player queue", queue.currentTrack));
  events.on(GuildQueueEvent.PlayerError, (queue, error, track) => onPlayerError(queue, error, "Player stream", track));
  events.on(GuildQueueEvent.AudioTrackAdd, (queue, track) => {
    try {
      addTrackMetadata(queue, track);
    } catch (error) {
      const record = queueError(queue, error, "Track metadata");
      logger[errorLevel(record.code)](record, "Operation failed");
    }
  });
  events.on(GuildQueueEvent.PlayerStart, (queue, track) =>
    sendPlaybackNotification(queue, track, "Now playing:", "Player start notification")
  );
  events.on(GuildQueueEvent.PlayerFinish, (queue, track) =>
    sendPlaybackNotification(queue, track, "Finished playing", "Player finish notification")
  );
}
