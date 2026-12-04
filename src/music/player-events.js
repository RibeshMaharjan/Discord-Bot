import { GuildQueueEvent } from "discord-player";
import { EmbedBuilder } from "discord.js";

export function registerPlayerEvents(player) {
  player.events.on(GuildQueueEvent.AudioTrackAdd, async (queue, track) => {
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
  });

  player.events.on(GuildQueueEvent.PlayerStart, async (queue, track) => {
    const { channel } = queue.metadata;

    const embed = new EmbedBuilder()
      .setDescription(`Now playing: **[${track.title}]**`)
      .setThumbnail(track.thumbnail || null)
      .setFooter({ text: `Duration: ${track.duration}` });

    await channel.send({ embeds: [embed] });
  });

  player.events.on(GuildQueueEvent.PlayerFinish, async (queue, track) => {
    const { channel } = queue.metadata;

    const embed = new EmbedBuilder()
      .setDescription(`Finished playing **[${track.title}]**`)
      .setThumbnail(track.thumbnail || null)
      .setFooter({ text: `Duration: ${track.duration}` });

    await channel.send({ embeds: [embed] });
  });
}
