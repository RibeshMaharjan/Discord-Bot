import ytdl from "@distube/ytdl-core";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { CommandError } from "../utils/buildError.js";
import { getRequestDeadline, getRequestSignal } from "../utils/request-context.js";

const YT_DLP_MAX_BUFFER = 1024 * 1024 * 1024;
const YT_DLP_TIMEOUT_MS = 15_000;
export const YOUTUBE_REQUEST_TIMEOUT_MS = 60_000;
const execFileAsync = promisify(execFile);
const ytDlpBinDir = fileURLToPath(new URL("../bin/", import.meta.resolve("@distube/yt-dlp")));

export class YouTubeExtractionTimeoutError extends CommandError {
  constructor() {
    super("YouTube extraction timed out. Please try again.", "ETIMEDOUT");
  }
}

export async function getYtDlpInfo(url, args) {
  const signal = getRequestSignal();
  const deadline = getRequestDeadline();
  signal?.throwIfAborted();
  const remainingMs = deadline - performance.now();
  if (remainingMs <= 0) {
    throw new YouTubeExtractionTimeoutError();
  }

  const binary = path.resolve(
    process.env.YTDLP_DIR || ytDlpBinDir,
    process.env.YTDLP_FILENAME || (process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp")
  );
  try {
    const { stdout } = await execFileAsync(binary, [
      // yt-dlp only enables Deno by default. Use the Node executable running the bot.
      "--ignore-config", "--js-runtimes", `node:${process.execPath}`,
      "--no-warnings", "--dump-single-json", ...args, "--", url,
    ], {
      maxBuffer: YT_DLP_MAX_BUFFER,
      timeout: Math.ceil(Math.min(YT_DLP_TIMEOUT_MS, remainingMs)),
      killSignal: "SIGKILL",
      signal,
    });
    return JSON.parse(stdout);
  } catch (error) {
    signal?.throwIfAborted();
    if (error.killed === true && error.signal === "SIGKILL" && error.code === null) {
      throw new YouTubeExtractionTimeoutError();
    }
    throw error;
  }
}

export function selectYouTubeAudioFormat(formats) {
  if (!Array.isArray(formats)) return null;

  let audioOnly = null;
  let combined = null;
  // yt-dlp sorts formats from worst to best. Keep the first match in each tier.
  for (let index = formats.length - 1; index >= 0; index--) {
    const format = formats[index];
    if (
      typeof format?.acodec !== "string" || !format.acodec ||
      format.acodec === "none" || format.acodec === "unknown" ||
      typeof format.vcodec !== "string" || !format.vcodec ||
      format.vcodec === "unknown" || format.has_drm
    ) continue;

    if (format.protocol !== undefined && format.protocol !== "http" && format.protocol !== "https") {
      continue;
    }
    if (typeof format.url !== "string" || !URL.canParse(format.url)) continue;
    const url = new URL(format.url);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      /\.(?:m3u8?|mpd)$/i.test(url.pathname)
    ) continue;

    if (format.vcodec === "none") {
      if (format.acodec === "opus") return format;
      audioOnly ??= format;
    } else {
      combined ??= format;
    }
  }

  return audioOnly ?? combined;
}

const YOUTUBE_HOST = /^(?:(?:www|m|music|gaming)\.)?youtube\.com$/;

function parseWebUrl(url) {
  if (typeof url !== "string" || !URL.canParse(url)) return null;
  const parsed = new URL(url);
  if (parsed.username || parsed.password || parsed.port) return null;
  return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
}

function isVideo(parsed) {
  const { hostname, pathname, searchParams } = parsed;
  if (hostname === "youtu.be") return /^\/[\w-]{11}\/?$/.test(pathname);
  if (!YOUTUBE_HOST.test(hostname)) return false;
  if (pathname !== "/watch") return /^\/(?:embed|v|shorts|live)\/[\w-]{11}\/?$/.test(pathname);

  // ytdl accepts IDs on arbitrary paths and truncates long IDs.
  const ids = searchParams.getAll("v");
  return ids.length === 1 && ids[0].length === 11 && ytdl.validateID(ids[0]);
}

export function getYouTubeVideoUrl(url) {
  const parsed = parseWebUrl(url);
  return parsed && isVideo(parsed) ? parsed.href : null;
}

export function getYouTubePlaylistUrl(url) {
  const parsed = parseWebUrl(url);
  if (!parsed) return null;
  const lists = parsed.searchParams.getAll("list");
  if (lists.length !== 1 || !/^[\w-]+$/.test(lists[0])) return null;
  const playlist = YOUTUBE_HOST.test(parsed.hostname) && parsed.pathname === "/playlist";
  return playlist || isVideo(parsed) ? parsed.href : null;
}
