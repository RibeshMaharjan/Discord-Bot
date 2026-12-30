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

export function getYouTubePlaylistUrl(url) {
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
