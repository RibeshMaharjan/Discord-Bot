import ytdl from "@distube/ytdl-core";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const YT_DLP_MAX_BUFFER = 1024 * 1024 * 1024;
const execFileAsync = promisify(execFile);
const ytDlpBinDir = fileURLToPath(new URL("../bin/", import.meta.resolve("@distube/yt-dlp")));

export async function getYtDlpInfo(url, args) {
  const binary = path.resolve(
    process.env.YTDLP_DIR || ytDlpBinDir,
    process.env.YTDLP_FILENAME || (process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp")
  );
  const { stdout } = await execFileAsync(binary, [
    "--no-warnings", "--dump-single-json", ...args, "--", url,
  ], { maxBuffer: YT_DLP_MAX_BUFFER });
  return JSON.parse(stdout);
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
