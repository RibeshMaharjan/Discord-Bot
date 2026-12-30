# Project review issues

Review baseline is commit `e0c04b3`. Open findings are based on the current source. Live Discord playback and a fresh Docker build remain unverified.

## High priority

| ID | Issue | Suggested fix |
| --- | --- | --- |
| 2 | **YouTube cookies can be copied into Docker images.** The bot writes decoded cookies to a shared `cookies.txt` in the working directory. The file persists there and is included by `COPY . .` when present. [.dockerignore](.dockerignore#L8) · [Cookie handling](src/commands/play.js#L52) · [Docker copy](Dockerfile#L17) | Exclude the cookie file from Docker's build context. Use a private temporary file or runtime secret mount for extraction. |

## Medium priority

| ID | Issue | Suggested fix |
| --- | --- | --- |
| 7 | **Long queues could exceed Discord's embed description limit.** [Queue rendering](src/utils/queuePagination.js#L28) | **RESOLVED** — `/queue` displays one page of up to 4,096 characters. Previous and Next update the original message using the live queue. [Offline tests](test/queue-pagination.test.js) cover page limits, navigation and stale buttons. |
| 10 | **YouTube playback requires cookies even when extraction could work without them.** An unset `COOKIE_TXT` throws during decoding, and simultaneous requests share a file that `yt-dlp` can also update. [Cookie handling](src/commands/play.js#L52) · [Invocation](src/commands/play.js#L26) | Treat absent cookies as optional where supported, validate configured cookies, and isolate cookie files across requests. |
| 11 | **YouTube extraction could occupy a command indefinitely.** | **RESOLVED** — YouTube URL and playlist requests have a 60-second processing deadline. Each extraction subprocess has a timeout of up to 15 seconds. The reply counts tracks already added and playlist entries skipped at the deadline. [Offline tests](test/youtube-timeout.test.js) cover subprocess termination, stalled playback, and partial playlist results. |
| 12 | **The YouTube format filter rejects playable non-Opus audio.** Extraction allows `bestaudio/best`, but playback requires an Opus entry and only checks the audio codec when choosing it. [Format selection](src/commands/play.js#L316) | Prefer an audio-only format compatible with the player and define a fallback through FFmpeg. |
| 13 | **Failed YouTube enqueue attempts could leave stale track metadata.** | **RESOLVED** — Metadata is staged immediately before adding a track. The enqueue path clears it if the track-add event leaves it unused. [Enqueue cleanup](src/music/youtube-playback.js#L88) |
| 14 | **`/play` option and acknowledgment behavior is inconsistent.** The command allows multiple options and silently prioritizes URL, then song, then playlist. It loads extractors before deferring and does not await the invalid-URL follow-up. [Options](src/commands/play.js#L61) · [Acknowledgment](src/commands/play.js#L90) · [Invalid URL](src/commands/play.js#L145) · [Invalid playlist](src/commands/play.js#L239) | Validate that exactly one option is present, acknowledge promptly, and await the error response. |

## Setup and maintenance

| ID | Issue | Suggested fix |
| --- | --- | --- |
| 15 | **Setup is undocumented.** The README contains only the title. The code expects Discord credentials and privileged intents, and the YouTube and Docker paths have their own runtime requirements. [README](README.md#L1) · [Discord client setup](src/index.js#L15) · [Dockerfile](Dockerfile#L10) | Document Node requirements, Discord permissions and intents, environment variable names, and local and Docker startup. |
| 16 | **Startup configuration failures are hard to diagnose.** The token and application ID are used without explicit startup validation. The client also requests Message Content although its current commands use interactions. [Intents](src/index.js#L16) · [Application ID](src/index.js#L58) · [Login](src/index.js#L178) | Validate required settings before login, handle login failure explicitly, and narrow intents to those used by the bot. |
| 18 | **The Docker build leaves dependency resolution and binary versions variable.** The image runs `npm install` with a committed lockfile, and the managed installer fetches its release asset at build time. [Docker install](Dockerfile#L7) · [Managed binary dependency](package.json#L23) | Use the committed dependency tree for clean builds and document or pin the binary version and install behavior. |

## Addressed since the original review

- Issue 11. The deadline covers processing after Discord acknowledges the command. An in-flight voice connection or playback startup can finish after the deadline. If it never settles, it can keep later playback requests waiting for the guild queue lock. A timed-out request cannot add another track after the deadline. [Queue handling](src/music/youtube-playback.js#L46)
- Issue 4. Server admins set their member announcement channel with `/setup announcements`. Join and leave events resolve that channel through the event server's cache and verify ownership and send permissions. [Setup command](src/commands/setup.js) · [Announcement channel lookup](src/events/memberAnnouncementChannel.js)
- Issue 8. Player start/finish notifications, join/leave announcements, and welcome/goodbye DMs handle send and DM failures locally without interrupting the other notifications. [Player notifications](src/music/player-events.js) · [Join and leave announcements](src/events/guildMemberAdd.js) · [Departure DMs](src/events/guildMemberRemove.js)
- Issue 9. Guild slash commands are registered automatically when the bot joins a server through the guild command manager. [Guild command registration](src/events/guildCreate.js)
- New server onboarding. New servers get an onboarding prompt with a select menu (custom_id `setup:announcements`) for choosing the announcement channel, with system-channel, first-sendable-channel, and owner-DM fallbacks. Onboarding runs once per server via persisted settings; the channel can also be set with `/setup announcements`. [Guild create handler](src/events/guildCreate.js) · [Select menu handling](src/events/interactionCreate.js) · [Settings store](src/announcement-settings.js)
- Issue 17. The placeholder test script was replaced with `node --test`; settings, error handling, onboarding, command registration, and select menu interaction coverage now run with `npm test`.
- Issue 2. YouTube cookies can be copied into Docker images. Added `cookies.txt` to `.dockerignore` to exclude from Docker build context. [Docker ignore](.dockerignore#L10)
- Issue 1. `/play song` rejects URLs and extractor prefixes before invoking Discord Player, forces search mode, and excludes the attachment extractor from that search. [Search validation](src/utils/validation.js#L4) · [Play command](src/commands/play.js#L77)
- Issue 5. `/pause`, `/skip`, and `/exit` now require the caller to be in the bot's voice channel before changing playback. [Shared access check](src/utils/validation.js#L48)
- Issue 6. `/queue` still lists upcoming tracks while playback is idle. `/skip` checks for a current track and confirms the skip only if the player reports success. [Queue command](src/commands/queue.js#L39) · [Skip command](src/commands/skip.js#L28)
- Issue 3. `/exit` now validates the queue before replying. The command checks for a current track and returns "There is no song playing" when idle, then exits. [Exit command](src/commands/exit.js#L25)
- The lockfile now includes Discord Player and Discord VoIP 7.2.0 plus `@snazzah/davey`, addressing the dependency gap for Discord voice encryption. A clean-install voice smoke test is still pending. [Discord Player](package-lock.json#L1888) · [Voice package](package-lock.json#L1909) · [DAVE dependency](package-lock.json#L1291)
- Standard YouTube playlist links pass the playlist-specific validator. Tracks are attempted in order, and the reply reports the actual queued and failed counts. [Playlist validation](src/commands/play.js#L37) · [Enqueue loop](src/commands/play.js#L253)
- The URL path now resolves metadata once and reports extraction or playback errors through the command handler. The project uses package-managed `yt-dlp` and FFmpeg binaries, and the standalone installs were removed from Docker. [Single-track playback](src/commands/play.js#L316) · [Dependencies](package.json#L20) · [Dockerfile](Dockerfile#L10)
