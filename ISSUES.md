# Project review issues

Review baseline is commit `e0c04b3`. Open findings are based on the current source. Live Discord playback and a fresh Docker build remain unverified.

## High priority

| ID | Issue | Suggested fix |
| --- | --- | --- |
| 1 | **Arbitrary network requests from `/play song`.** Raw input reaches Discord Player with `AttachmentExtractor` enabled. Its arbitrary-URL path makes a request before checking the media type, exposing network destinations reachable by the bot. [Extractor registration](src/commands/play.js#L94) · [Input handling](src/commands/play.js#L189) | Separate text searches from approved media URLs. Block private destinations and enforce the same destination checks after redirects. |
| 2 | **YouTube cookies can be copied into Docker images.** The bot writes decoded cookies to a shared `cookies.txt` in the working directory. The file persists there and is included by `COPY . .` when present. [.dockerignore](.dockerignore#L8) · [Cookie handling](src/commands/play.js#L52) · [Docker copy](Dockerfile#L17) | Exclude the cookie file from Docker's build context. Use a private temporary file or runtime secret mount for extraction. |
| 3 | **The command error handler can fail after a reply.** It always calls `reply()`, which Discord.js rejects once the interaction is deferred or answered. The empty-queue `/exit` path replies and then throws on `queue.clear()`, triggering this failure. [Dispatcher](src/index.js#L78) · [Exit command](src/commands/exit.js#L23) | Return immediately after the empty-queue reply. Use the interaction's reply state to select the error response and handle failures when sending it. |
| 4 | **Join and leave announcements can disclose member activity across servers.** Both handlers use one hard-coded channel from the client's global cache. A member event from another server can be posted there. [Join handler](src/index.js#L139) · [Leave handler](src/index.js#L151) | Configure the announcement channel per server and resolve it within the event's server. |

## Medium priority

| ID | Issue | Suggested fix |
| --- | --- | --- |
| 5 | **Playback controls lack the voice-channel check used by `/play`.** Users who can invoke `/pause`, `/skip`, and `/exit` can change a shared session from outside its voice channel. [Pause](src/commands/pause.js#L20) · [Skip](src/commands/skip.js#L19) · [Exit](src/commands/exit.js#L21) | Apply a shared session-access check before changing playback. |
| 6 | **`/skip` and `/queue` can throw when a queue exists without a current track.** Both read `currentTrack.title` after checking only that a queue exists. [Skip](src/commands/skip.js#L28) · [Queue](src/commands/queue.js#L39) | Handle idle queues explicitly and check whether skipping succeeded before confirming it. |
| 7 | **Long queues can exceed Discord's embed description limit.** The command sends every queued title in one embed. [Queue rendering](src/commands/queue.js#L33) | Paginate or truncate the output and report how many tracks are omitted. |
| 8 | **Announcement sends can reject without handling.** Player start and finish messages, member channel posts, and welcome DMs lack local rejection handling. Missing permissions, deleted channels, and closed DMs can trigger these failures. [Player notifications](src/index.js#L112) · [Member notifications](src/index.js#L139) | Await or catch each send and handle expected Discord API errors without interrupting playback or other notifications. |
| 9 | **New servers miss slash command registration until restart.** Registration runs only for servers in the ready-time cache. [Registration](src/index.js#L50) | Reuse guild registration when the bot joins a server. |
| 10 | **YouTube playback requires cookies even when extraction could work without them.** An unset `COOKIE_TXT` throws during decoding, and simultaneous requests share a file that `yt-dlp` can also update. [Cookie handling](src/commands/play.js#L52) · [Invocation](src/commands/play.js#L26) | Treat absent cookies as optional where supported, validate configured cookies, and isolate cookie files across requests. |
| 11 | **YouTube extraction can occupy a command indefinitely.** The subprocess has no timeout or cancellation. Multiple playlist items each launch another extraction. [Subprocess](src/commands/play.js#L26) · [Playlist loop](src/commands/play.js#L258) | Set a subprocess deadline and enforce a total time limit for each request. |
| 12 | **The YouTube format filter rejects playable non-Opus audio.** Extraction allows `bestaudio/best`, but playback requires an Opus entry and only checks the audio codec when choosing it. [Format selection](src/commands/play.js#L316) | Prefer an audio-only format compatible with the player and define a fallback through FFmpeg. |
| 13 | **Failed YouTube enqueue attempts can leave stale track metadata.** The map entry is written before `player.play()`, and successful track-add events are the only cleanup path. [Metadata insertion](src/commands/play.js#L347) · [Metadata cleanup](src/index.js#L91) | Clear the pending entry when enqueueing fails. |
| 14 | **`/play` option and acknowledgment behavior is inconsistent.** The command allows multiple options and silently prioritizes URL, then song, then playlist. It loads extractors before deferring and does not await the invalid-URL follow-up. [Options](src/commands/play.js#L61) · [Acknowledgment](src/commands/play.js#L90) · [Invalid URL](src/commands/play.js#L145) · [Invalid playlist](src/commands/play.js#L239) | Validate that exactly one option is present, acknowledge promptly, and await the error response. |

## Setup and maintenance

| ID | Issue | Suggested fix |
| --- | --- | --- |
| 15 | **Setup is undocumented.** The README contains only the title. The code expects Discord credentials and privileged intents, and the YouTube and Docker paths have their own runtime requirements. [README](README.md#L1) · [Discord client setup](src/index.js#L15) · [Dockerfile](Dockerfile#L10) | Document Node requirements, Discord permissions and intents, environment variable names, and local and Docker startup. |
| 16 | **Startup configuration failures are hard to diagnose.** The token and application ID are used without explicit startup validation. The client also requests Message Content although its current commands use interactions. [Intents](src/index.js#L16) · [Application ID](src/index.js#L58) · [Login](src/index.js#L178) | Validate required settings before login, handle login failure explicitly, and narrow intents to those used by the bot. |
| 17 | **Package scripts reference missing functionality.** The `command` script targets an absent `src/command.js`. The test script is a placeholder that always fails, and the repository has no automated tests. [Scripts](package.json#L11) | Correct the script and add coverage for command replies, queue state, playlist failures, and guild registration. |
| 18 | **The Docker build leaves dependency resolution and binary versions variable.** The image runs `npm install` with a committed lockfile, and the managed installer fetches its release asset at build time. [Docker install](Dockerfile#L7) · [Managed binary dependency](package.json#L23) | Use the committed dependency tree for clean builds and document or pin the binary version and install behavior. |

## Addressed since the original review

- The lockfile now includes Discord Player and Discord VoIP 7.2.0 plus `@snazzah/davey`, addressing the dependency gap for Discord voice encryption. A clean-install voice smoke test is still pending. [Discord Player](package-lock.json#L1888) · [Voice package](package-lock.json#L1909) · [DAVE dependency](package-lock.json#L1291)
- Standard YouTube playlist links pass the playlist-specific validator. Tracks are attempted in order, and the reply reports the actual queued and failed counts. [Playlist validation](src/commands/play.js#L37) · [Enqueue loop](src/commands/play.js#L253)
- The URL path now resolves metadata once and reports extraction or playback errors through the command handler. The project uses package-managed `yt-dlp` and FFmpeg binaries, and the standalone installs were removed from Docker. [Single-track playback](src/commands/play.js#L316) · [Dependencies](package.json#L20) · [Dockerfile](Dockerfile#L10)
