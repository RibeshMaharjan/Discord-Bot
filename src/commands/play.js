import {
  AttachmentExtractor,
  SoundCloudExtractor,
  SpotifyExtractor,
} from "@discord-player/extractor";
import ytdl from "@distube/ytdl-core";

import { QueryType, useMainPlayer } from "discord-player";
import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import {
  getYouTubePlaylistUrl,
  getYtDlpInfo,
  YOUTUBE_REQUEST_TIMEOUT_MS,
  YouTubeExtractionTimeoutError,
} from "../music/youtube.js";
import {
  beforeYouTubeDeadline,
  enqueueYouTubeTrack,
  YouTubeRequestTimeoutError,
} from "../music/youtube-playback.js";
import { CommandError } from "../utils/buildError.js";
import { handleEventError } from "../utils/errorHandler.js";
import { requirePlaybackVoiceChannel, requireSongSearchText } from "../utils/validation.js";

const PLAYLIST_ITEMS = "1-10";
const PLAYBACK_STARTUP_TIMEOUT = "playback startup timed out";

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
    const urlOption = interaction.options.getString("url");
    const songOption = interaction.options.getString("song");
    const playlistOption = interaction.options.getString("playlist");
    const isYouTubeRequest = Boolean(urlOption || (!songOption && playlistOption));
    const deadline = performance.now() + YOUTUBE_REQUEST_TIMEOUT_MS;

    const loadExtractors = () => player.extractors.loadMulti([
      AttachmentExtractor,
      SoundCloudExtractor,
      SpotifyExtractor,
    ]);
    if (isYouTubeRequest) {
      await beforeYouTubeDeadline(deadline, loadExtractors);
    } else {
      await loadExtractors();
    }

    // Voice state can change while the extractors load.
    const voiceChannel = requirePlaybackVoiceChannel(interaction);

    if (urlOption) {
      const url = urlOption;

      if (!ytdl.validateURL(url)) {
        await interaction.editReply("Invalid YouTube URL.");
        return;
      }

      const { metadata, startupTimedOut } = await playSingleSong(url);

      // Send an embed with the video info
      const embed = new EmbedBuilder()
        .setDescription(`Added **[${metadata.title}]** to the queue.`)
        .setThumbnail(metadata.thumbnail || null)
        .setFooter({
          text: `Duration: ${metadata.duration}${startupTimedOut ? ` (${PLAYBACK_STARTUP_TIMEOUT})` : ""}`,
        });

      await interaction.editReply({ embeds: [embed] });
    } else if (songOption) {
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
    } else if (playlistOption) {
      const url = getYouTubePlaylistUrl(playlistOption);

      if (url === null) {
        await interaction.editReply("Invalid YouTube URL.");
        return;
      }

      let playlist;
      try {
        playlist = await getYtDlpInfo(url, [
          "--flat-playlist", "--yes-playlist", "--playlist-items", PLAYLIST_ITEMS,
        ], deadline);
      } catch (error) {
        if (error instanceof YouTubeExtractionTimeoutError) {
          throw new CommandError("Playlist extraction timed out. Please try again.");
        }
        throw error;
      }
      if (performance.now() >= deadline) throw new YouTubeRequestTimeoutError();

      const entries = playlist.entries?.filter((entry) => entry?.url);
      if (!entries?.length) {
        throw new CommandError("No videos found for this playlist.");
      }

      const errors = [];
      let queuedCount = 0;
      let startupTimedOut = false;
      for (const entry of entries) {
        if (performance.now() >= deadline) break;
        try {
          ({ startupTimedOut } = await playSingleSong(entry.url));
          queuedCount++;
          if (startupTimedOut) break;
        } catch (error) {
          if (
            error instanceof YouTubeRequestTimeoutError ||
            (error instanceof YouTubeExtractionTimeoutError && performance.now() >= deadline)
          ) {
            break;
          }
          errors.push(error);
        }
      }

      const skippedCount = entries.length - queuedCount - errors.length;
      const errorsToLog = queuedCount === 0 && skippedCount === 0 ? errors.slice(1) : errors;
      for (const error of errorsToLog) {
        handleEventError(error, "play playlist entry");
      }

      if (queuedCount === 0) {
        if (skippedCount > 0) {
          throw new YouTubeRequestTimeoutError();
        }
        throw errors[0];
      }

      const counts = [];
      if (errors.length > 0) counts.push(`${errors.length} failed`);
      if (skippedCount > 0) counts.push(`${skippedCount} skipped due to timeout`);
      if (startupTimedOut) counts.push(PLAYBACK_STARTUP_TIMEOUT);

      // Send an embed with the video info
      const embed = new EmbedBuilder()
        .setDescription(`Added **[${playlist.title}]** to the queue.`)
        .setThumbnail(playlist.thumbnails?.[0]?.url || null)
        .setFooter({
          text: counts.length > 0
            ? `Count: ${queuedCount} (${counts.join(", ")})`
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
      ], deadline);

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

      const startupTimedOut = await enqueueYouTubeTrack(
        player, interaction, voiceChannel, audioFormat.url, metadata, deadline
      );
      return { metadata, startupTimedOut };
    }
  },
};
