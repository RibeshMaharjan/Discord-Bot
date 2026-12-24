import {
  AttachmentExtractor,
  SoundCloudExtractor,
  SpotifyExtractor,
} from "@discord-player/extractor";
import ytdl from "@distube/ytdl-core";

import { QueryType, useMainPlayer, useQueue } from "discord-player";
import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { getYouTubePlaylistUrl, getYtDlpInfo } from "../music/youtube.js";
import { CommandError } from "../utils/buildError.js";
import { handleEventError } from "../utils/errorHandler.js";
import { requirePlaybackVoiceChannel, requireSongSearchText } from "../utils/validation.js";

const PLAYLIST_ITEMS = "1-10";

export default {
  data: new SlashCommandBuilder()
    // Play Commands
    .setName("play")
    .setDescription("Plays Music")
    .addStringOption(
      (option) =>
        option
          .setName("song") // Option name
          .setDescription("The song to play") // Option description
          .setRequired(false) // Make the option required
    )
    .addStringOption(
      (option) =>
        option
          .setName("playlist") // Option name
          .setDescription("Url of the Playlist") // Option description
          .setRequired(false) // Make the option required
    )
    .addStringOption(
      (option) =>
        option
          .setName("url") // Option name
          .setDescription("Url of the Song") // Option description
          .setRequired(false) // Make the option required
    ),
  /* Command Execution code
   *Add song to the queue
   */
  execute: async ({ interaction }) => {
    await interaction.deferReply();
    requirePlaybackVoiceChannel(interaction);
    const player = useMainPlayer();

    await player.extractors.loadMulti([
      AttachmentExtractor,
      SoundCloudExtractor,
      SpotifyExtractor,
    ]);

    // Voice state can change while the extractors load.
    const voiceChannel = requirePlaybackVoiceChannel(interaction);

    if (interaction.options.getString("url")) {
      const url = interaction.options.getString("url");

      if (!ytdl.validateURL(url)) {
        await interaction.editReply("Invalid YouTube URL.");
        return;
      }

      const metadata = await playSingleSong(url);

      // Send an embed with the video info
      const embed = new EmbedBuilder()
        .setDescription(`Added **[${metadata.title}]** to the queue.`)
        .setThumbnail(metadata.thumbnail || null)
        .setFooter({ text: `Duration: ${metadata.duration}` });

      await interaction.editReply({ embeds: [embed] });
    } else if (interaction.options.getString("song")) {
      const query = requireSongSearchText(interaction.options.getString("song", true));

      const result = await player.play(voiceChannel, query, {
        searchEngine: QueryType.AUTO_SEARCH,
        blockExtractors: [AttachmentExtractor.identifier],
        nodeOptions: {
          metadata: {
            channel: interaction.channel,
            customMetadata: new Map(),
          },
        },
      });

      const embed = new EmbedBuilder()
        .setDescription(
          `Added **[${result.track.title}](${result.track.url})** to the queue.`
        )
        .setThumbnail(result.track.thumbnail || undefined)
        .setFooter({ text: `Duration: ${result.track.duration}` });

      await interaction.editReply({
        embeds: [embed],
      });
    } else if (interaction.options.getString("playlist")) {
      const url = getYouTubePlaylistUrl(interaction.options.getString("playlist"));

      if (url === null) {
        await interaction.editReply("Invalid YouTube URL.");
        return;
      }

      const playlist = await getYtDlpInfo(url, [
        "--flat-playlist", "--yes-playlist", "--playlist-items", PLAYLIST_ITEMS,
      ]);

      const entries = playlist.entries?.filter((entry) => entry?.url);
      if (!entries?.length) {
        throw new CommandError("No videos found for this playlist.");
      }

      const errors = [];
      for (const entry of entries) {
        try {
          await playSingleSong(entry.url);
        } catch (error) {
          errors.push(error);
        }
      }

      const queuedCount = entries.length - errors.length;
      const errorsToLog = queuedCount === 0 ? errors.slice(1) : errors;
      for (const error of errorsToLog) {
        handleEventError(error, "play playlist entry");
      }

      if (queuedCount === 0) {
        throw errors[0];
      }

      // Send an embed with the video info
      const embed = new EmbedBuilder()
        .setDescription(`Added **[${playlist.title}]** to the queue.`)
        .setThumbnail(playlist.thumbnails?.[0]?.url || null)
        .setFooter({
          text: errors.length > 0
            ? `Count: ${queuedCount} (${errors.length} failed)`
            : `Count: ${queuedCount}`,
        });

      await interaction.editReply({ embeds: [embed] });
    } else {
      await interaction.editReply(`Please atleast one option`);
      return;
    }

    async function playSingleSong(url) {
      const video = await getYtDlpInfo(url, [
        "--format", "bestaudio/best", "--no-playlist",
      ]);

      const audioFormat = video.formats?.find(
        (format) => format.acodec === "opus"
      );
      if (!audioFormat?.url) {
        throw new CommandError("No audio stream found for this URL.");
      }

      const minute = Math.floor(video.duration / 60);
      const second = video.duration % 60;
      const metadata = {
        title: video.title,
        thumbnail: video.thumbnail || null,
        duration: `${minute}:${second}`,
        requestedBy: interaction.user,
      };

      let queue = useQueue(interaction.guild);
      if (!queue) {
        queue = player.nodes.create(interaction.guild, {
          metadata: {
            channel: interaction.channel,
            customMetadata: new Map(),
          },
        });
      }

      queue.metadata.customMetadata.set(audioFormat.url, metadata);
      await player.play(voiceChannel, audioFormat.url, {
        nodeOptions: {
          metadata: {
            channel: interaction.channel,
          },
        },
      });

      return metadata;
    }
  },
};
