import {
  AttachmentExtractor,
  SoundCloudExtractor,
  SpotifyExtractor,
} from "@discord-player/extractor";
import ytdl from "@distube/ytdl-core";

import { useMainPlayer, useQueue } from "discord-player";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import fs from "fs";
import path from "path";

import {
  EmbedBuilder,
  PermissionsBitField,
  SlashCommandBuilder,
} from "discord.js";

const PLAYLIST_ITEMS = "1-10";
const YT_DLP_MAX_BUFFER = 1024 * 1024 * 1024;
const execFileAsync = promisify(execFile);
const ytDlpBinDir = fileURLToPath(new URL("../bin/", import.meta.resolve("@distube/yt-dlp")));

async function getYtDlpInfo(url, cookies, args) {
  const binary = path.resolve(
    process.env.YTDLP_DIR || ytDlpBinDir,
    process.env.YTDLP_FILENAME || (process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp")
  );
  const { stdout } = await execFileAsync(binary, [
    "--cookies", cookies, "--no-warnings", "--dump-single-json", ...args, "--", url,
  ], { maxBuffer: YT_DLP_MAX_BUFFER });
  return JSON.parse(stdout);
}

function getYouTubePlaylistUrl(url) {
  if (!URL.canParse(url)) return null;

  const parsed = new URL(url);
  const { protocol, hostname, pathname, searchParams } = parsed;
  const isYouTubeHost =
    /^(?:(?:www|m|music|gaming)\.)?youtube\.com$/.test(hostname);

  return (
    (protocol === "https:" || protocol === "http:") &&
    Boolean(searchParams.get("list")) &&
    ((isYouTubeHost && pathname === "/playlist") || ytdl.validateURL(parsed.href))
  ) ? parsed.href : null;
}

function writeCookiesFile() {
  const cookiesPath = path.resolve("./cookies.txt");
  const cookieText = Buffer.from(process.env.COOKIE_TXT, "base64").toString(
    "utf-8"
  );
  fs.writeFileSync(cookiesPath, cookieText, "utf8");
  return cookiesPath;
}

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
    // Get the player instance, song query and voice channel
    const player = useMainPlayer();

    await player.extractors.loadMulti([
      AttachmentExtractor,
      SoundCloudExtractor,
      SpotifyExtractor,
    ]);

    const voiceChannel = interaction.member.voice.channel;

    await interaction.deferReply(); // Acknowledge the interaction to avoid timeouts

    // Check if the user is in a voice channel
    if (!voiceChannel) {
      await interaction.editReply("Your must be in a voice channel.");
      return;
    }

    // Check if the bot is already playing in a different voice channel
    if (
      interaction.guild.members.me.voice.channel &&
      interaction.guild.members.me.voice.channel !== voiceChannel
    ) {
      return interaction.editReply(
        "I am already playing in a different voice channel!"
      );
    }

    // Check if the bot has permission to join the voice channel
    if (
      !voiceChannel
        .permissionsFor(interaction.guild.members.me)
        .has(PermissionsBitField.Flags.Connect)
    ) {
      return interaction.editReply(
        "I do not have permission to join your voice channel!"
      );
    }

    // Check if the bot has permission to speak in the voice channel
    if (
      !voiceChannel
        .permissionsFor(interaction.guild.members.me)
        .has(PermissionsBitField.Flags.Speak)
    ) {
      return interaction.editReply(
        "I do not have permission to speak in your voice channel!"
      );
    }

    if (interaction.options.getString("url")) {
      const url = interaction.options.getString("url");

      if (!ytdl.validateURL(url))
        return void interaction.followUp({
          content: "Invalid YouTube URL.",
        });

      try {
        const metadata = await playSingleSong(url, writeCookiesFile());

        // Send an embed with the video info
        const embed = new EmbedBuilder()
          .setDescription(`Added **[${metadata.title}]** to the queue.`)
          .setThumbnail(metadata.thumbnail || null)
          .setFooter({ text: `Duration: ${metadata.duration}` });

        await interaction.editReply({ embeds: [embed] });
      } catch (error) {
        switch (error.code) {
          case "ERR_NO_RESULT":
            console.log(error);
            await interaction.editReply(
              `No results found for "${url}". Please try a different search term.`
            );
            break;
          case "InteractionNotReplied":
            console.log(error);
            await interaction.editReply(
              "It seems I didn't respond in time. Please try again."
            );
            break;
          case 10062:
            console.log(error);
            await interaction.editReply(
              "Unknown interaction error. The command might have expired."
            );
            break;
          default:
            console.log(error);
            const errorMessage =
              error.message || "An error occurred while playing the song!";
            await interaction.editReply(`Error: ${errorMessage}`);
            break;
        }
      }
    } else if (interaction.options.getString("song")) {
        const query = interaction.options.getString("song", true);

      try {
        const result = await player.play(voiceChannel, query, {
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
      } catch (error) {
        switch (error.code) {
          case "ERR_NO_RESULT":
            console.log(error);
            await interaction.editReply(
              `No results found for "${query}". Please try a different search term.`
            );
            break;
          case "InteractionNotReplied":
            console.log(error);
            await interaction.editReply(
              "It seems I didn't respond in time. Please try again."
            );
            break;
          case 10062:
            console.log(error);
            await interaction.editReply(
              "Unknown interaction error. The command might have expired."
            );
            break;
          default:
            console.log(error);
            const errorMessage =
              error.message || "An error occurred while playing the song!";
            await interaction.editReply(`Error: ${errorMessage}`);
            break;
        }
      }
    } else if (interaction.options.getString("playlist")) {
      const url = getYouTubePlaylistUrl(interaction.options.getString("playlist"));

      if (url === null)
        return void interaction.followUp({
          content: "Invalid YouTube URL.",
        });

      try {
        const cookies = writeCookiesFile();
        const playlist = await getYtDlpInfo(url, cookies, [
          "--flat-playlist", "--yes-playlist", "--playlist-items", PLAYLIST_ITEMS,
        ]);

        const entries = playlist.entries?.filter((entry) => entry?.url);
        if (!entries?.length) {
          throw new Error("No videos found for this playlist.");
        }

        const errors = [];
        for (const entry of entries) {
          try {
            await playSingleSong(entry.url, cookies);
          } catch (error) {
            errors.push(error);
          }
        }

        const queuedCount = entries.length - errors.length;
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
      } catch (error) {
        switch (error.code) {
          case "ERR_NO_RESULT":
            console.log(error);
            await interaction.editReply(
              `No results found for "${url}". Please try a different search term.`
            );
            break;
          case "InteractionNotReplied":
            console.log(error);
            await interaction.editReply(
              "It seems I didn't respond in time. Please try again."
            );
            break;
          case 10062:
            console.log(error);
            await interaction.editReply(
              "Unknown interaction error. The command might have expired."
            );
            break;
          default:
            console.log(error);
            const errorMessage =
              error.message || "An error occurred while playing the song!";
            await interaction.editReply(`Error: ${errorMessage}`);
            break;
        }
      }
    } else {
      await interaction.editReply(`Please atleast one option`);
      return;
    }

    async function playSingleSong(url, cookies) {
      const video = await getYtDlpInfo(url, cookies, [
        "--format", "bestaudio/best", "--no-playlist",
      ]);

      const audioFormat = video.formats?.find(
        (format) => format.acodec === "opus"
      );
      if (!audioFormat?.url) {
        throw new Error("No audio stream found for this URL.");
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
