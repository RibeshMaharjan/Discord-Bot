import { playbackSignal } from "../music/playback-session.js";
import {
  AttachmentExtractor,
  SoundCloudExtractor,
  SpotifyExtractor,
} from "@discord-player/extractor";

import { QueryType, useMainPlayer } from "discord-player";
import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import {
  getYouTubePlaylistUrl,
  getYouTubeVideoUrl,
  getYtDlpInfo,
  selectYouTubeAudioFormat,
  YOUTUBE_REQUEST_TIMEOUT_MS,
  YouTubeExtractionTimeoutError,
} from "../music/youtube.js";
import {
  beforeYouTubeDeadline,
  enqueueSearchResult,
  enqueueYouTubeTrack,
  YouTubeRequestTimeoutError,
} from "../music/youtube-playback.js";
import { CommandError } from "../utils/buildError.js";
import { handleEventError } from "../utils/errorHandler.js";
import { runWithRequestContext } from "../utils/request-context.js";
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
    const session = interaction.guild && playbackSignal(interaction.guild);
    await interaction.deferReply();
    session?.throwIfAborted();
    const suppliedOptions = ["song", "url", "playlist"]
      .map((name) => [name, interaction.options.getString(name)])
      .filter(([, value]) => value !== null && value !== undefined);
    if (suppliedOptions.length !== 1) {
      throw new CommandError("Provide exactly one option: song, url, or playlist.");
    }

    const [[option, value]] = suppliedOptions;
    let input;
    // Reject invalid input before extractor loading can delay or mask the error.
    if (option === "song") {
      input = requireSongSearchText(value);
    } else {
      input = option === "playlist" ? getYouTubePlaylistUrl(value) : getYouTubeVideoUrl(value);
      if (input === null) throw new CommandError("Invalid YouTube URL.");
    }

    requirePlaybackVoiceChannel(interaction);
    const player = useMainPlayer();
    const deadline = performance.now() + YOUTUBE_REQUEST_TIMEOUT_MS;

    return runWithRequestContext(
      { guildId: interaction.guild?.id, signal: session ?? undefined, deadline },
      () => executePlay({ interaction, player, session, option, input, deadline })
    );
  },
};

async function executePlay({ interaction, player, session, option, input, deadline }) {
  const loadExtractors = () => player.extractors.loadMulti([
    AttachmentExtractor,
    SoundCloudExtractor,
    SpotifyExtractor,
  ]);
  if (option === "url" || option === "playlist") {
    await beforeYouTubeDeadline(deadline, loadExtractors);
  } else {
    await loadExtractors();
  }

  // Voice state can change while the extractors load.
  session.throwIfAborted();
  const voiceChannel = requirePlaybackVoiceChannel(interaction);

  if (option === "url") {
    const { metadata, startupTimedOut } = await playSingleSong(input);

    // Send an embed with the video info
    const embed = new EmbedBuilder()
      .setDescription(`Added **[${metadata.title}]** to the queue.`)
      .setThumbnail(metadata.thumbnail || null)
      .setFooter({
        text: `Duration: ${metadata.duration}${startupTimedOut ? ` (${PLAYBACK_STARTUP_TIMEOUT})` : ""}`,
      });

    await interaction.editReply({ embeds: [embed] });
  } else if (option === "song") {
    const result = await player.search(input, {
      searchEngine: QueryType.AUTO_SEARCH,
      blockExtractors: [AttachmentExtractor.identifier],
    });
    session.throwIfAborted();
    if (result.isEmpty()) throw new CommandError("No results found. Please try a different search term.");
    await enqueueSearchResult(player, interaction, voiceChannel, result, { session });
    const [track] = result.tracks;

    const embed = new EmbedBuilder()
      .setDescription(
        `Added **[${track.title}](${track.url})** to the queue.`
      )
      .setThumbnail(track.thumbnail || undefined)
      .setFooter({ text: `Duration: ${track.duration}` });

    await interaction.editReply({
      embeds: [embed],
    });
  } else {
    let playlist;
    try {
      playlist = await getYtDlpInfo(input, [
        "--flat-playlist", "--yes-playlist", "--playlist-items", PLAYLIST_ITEMS,
      ]);
    } catch (error) {
      if (error instanceof YouTubeExtractionTimeoutError) {
        throw new CommandError("Playlist extraction timed out. Please try again.");
      }
      throw error;
    }
    if (performance.now() >= deadline) throw new YouTubeRequestTimeoutError();

    session.throwIfAborted();
    const entries = playlist.entries;
    if (!Array.isArray(entries) || !entries.length) {
      throw new CommandError("No videos found for this playlist.");
    }

    const errors = [];
    let queuedCount = 0;
    let startupTimedOut = false;
    for (const entry of entries) {
      session.throwIfAborted();
      if (performance.now() >= deadline) break;
      try {
        const videoUrl = getYouTubeVideoUrl(entry?.url);
        if (!videoUrl) throw new CommandError("Invalid playlist entry.");
        ({ startupTimedOut } = await playSingleSong(videoUrl));
        queuedCount++;
        if (startupTimedOut) break;
      } catch (error) {
        session.throwIfAborted();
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
  }

  async function playSingleSong(url) {
    const video = await getYtDlpInfo(url, ["--format", "bestaudio/best", "--no-playlist"]);

    session.throwIfAborted();
    const audioFormat = selectYouTubeAudioFormat(video?.formats);
    if (audioFormat === null) {
      throw new CommandError("No audio stream found for this URL.");
    }

    const minute = Math.floor(video.duration / 60);
    const second = String(Math.floor(video.duration % 60)).padStart(2, "0");
    const metadata = {
      title: video.title,
      thumbnail: video.thumbnail || null,
      duration: Number.isFinite(video.duration) ? `${minute}:${second}` : "Unknown",
      requestedBy: interaction.user,
    };

    const startupTimedOut = await enqueueYouTubeTrack(
      player, interaction, voiceChannel, audioFormat.url, metadata, deadline, session
    );
    return { metadata, startupTimedOut };
  }
}
