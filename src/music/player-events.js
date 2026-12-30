import { GuildQueueEvent } from "discord-player";
import { EmbedBuilder } from "discord.js";
import { catchEvent, handleEventError } from "../utils/errorHandler.js";
import logger from "../utils/logger.js";

export function registerPlayerEvents(player) {
  player.events.on(GuildQueueEvent.Error, (_queue, error) =>
    handleEventError(error, "Player queue")
  );
  player.events.on(GuildQueueEvent.PlayerError, (_queue, error) =>
    handleEventError(error, "Player stream")
  );
  player.events.on(
    GuildQueueEvent.AudioTrackAdd,
    catchEvent("Track metadata", (queue, track) => {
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
    })
  );

  player.events.on(
    GuildQueueEvent.PlayerStart,
    catchEvent("Player start notification", async (queue, track) => {
      logger.info({ queueId: queue.id, trackTitle: track.title }, "Player start");
      const { channel } = queue.metadata;

      const embed = new EmbedBuilder()
        .setDescription(`Now playing: **[${track.title}]**`)
        .setThumbnail(track.thumbnail || null)
        .setFooter({ text: `Duration: ${track.duration}` });

      await channel.send({ embeds: [embed] });
    })
  );

  player.events.on(
    GuildQueueEvent.PlayerFinish,
    catchEvent("Player finish notification", async (queue, track) => {
      logger.info({ queueId: queue.id, trackTitle: track.title }, "Player finish");
      const { channel } = queue.metadata;

      const embed = new EmbedBuilder()
        .setDescription(`Finished playing **[${track.title}]**`)
        .setThumbnail(track.thumbnail || null)
        .setFooter({ text: `Duration: ${track.duration}` });

      await channel.send({ embeds: [embed] });
    })
  );
}
