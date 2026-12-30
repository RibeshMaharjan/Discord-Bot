import ytdl from "@distube/ytdl-core";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { CommandError } from "../utils/buildError.js";

const YT_DLP_MAX_BUFFER = 1024 * 1024 * 1024;
const YT_DLP_TIMEOUT_MS = 15_000;
export const YOUTUBE_REQUEST_TIMEOUT_MS = 60_000;
const execFileAsync = promisify(execFile);
const ytDlpBinDir = fileURLToPath(new URL("../bin/", import.meta.resolve("@distube/yt-dlp")));

export class YouTubeExtractionTimeoutError extends CommandError {
  constructor() {
    super("YouTube extraction timed out. Please try again.");
  }
}

export async function getYtDlpInfo(url, args, deadline = Infinity) {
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
      "--no-warnings", "--dump-single-json", ...args, "--", url,
    ], {
      maxBuffer: YT_DLP_MAX_BUFFER,
      timeout: Math.ceil(Math.min(YT_DLP_TIMEOUT_MS, remainingMs)),
      killSignal: "SIGKILL",
    });
    return JSON.parse(stdout);
  } catch (error) {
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

function parseWebUrl(url) {
  if (!URL.canParse(url)) return null;

  const parsed = new URL(url);
  return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
}

export function getYouTubeVideoUrl(url) {
  // ytdl checks the video ID and can accept non-web protocols.
  const parsed = parseWebUrl(url);
  return parsed !== null && ytdl.validateURL(parsed.href) ? parsed.href : null;
}

export function getYouTubePlaylistUrl(url) {
  const parsed = parseWebUrl(url);
  if (parsed === null) return null;

  const { hostname, pathname, searchParams } = parsed;
  const isYouTubeHost =
    /^(?:(?:www|m|music|gaming)\.)?youtube\.com$/.test(hostname);

  return (
    Boolean(searchParams.get("list")?.trim()) &&
    ((isYouTubeHost && pathname === "/playlist") || ytdl.validateURL(parsed.href))
  ) ? parsed.href : null;
}
