# Project review issues

Review baseline is commit `e0c04b3`. All 19 findings have code or documentation changes. Offline checks cover the fixes below. Live Discord checks and a fresh Docker build remain pending.

## Implemented fixes

| ID | Finding | Resolution |
| --- | --- | --- |
| 1 | `/play song` accepted URLs and extractor prefixes. | Search input rejects URLs and extractor prefixes before Discord Player runs. [Validation](src/utils/validation.js#L7) · [Command](src/commands/play.js#L75) |
| 2 | YouTube cookies could be copied into Docker images. | Playback no longer reads or writes cookies, and `cookies.txt` is excluded from Docker and Git. [.dockerignore](.dockerignore#L11) · [.gitignore](.gitignore#L4) · [yt-dlp invocation](src/music/youtube.js#L31) |
| 3 | `/exit` could report success while playback was idle. | The command checks for an active queue before replying. [Exit command](src/commands/exit.js#L23) |
| 4 | Member announcement channel selection and lookup were unreliable. | `/setup announcements` stores a server channel, and member handlers check the cached channel and send permissions. [Setup command](src/commands/setup.js) · [Channel lookup](src/events/memberAnnouncementChannel.js) |
| 5 | Playback controls did not require the caller to share the bot's voice channel. | Pause, skip, and exit check voice-channel access. [Shared access check](src/utils/validation.js#L56) |
| 6 | Queue and skip commands mishandled idle playback. | `/queue` lists upcoming tracks while idle, and `/skip` checks for a current track and successful skip. [Queue command](src/commands/queue.js#L14) · [Skip command](src/commands/skip.js#L25) |
| 7 | Long queues could exceed Discord's embed description limit. | `/queue` paginates the live queue and updates the existing reply. [Queue rendering](src/utils/queuePagination.js#L36) · [Tests](test/queue-pagination.test.js) |
| 8 | Notification failures could interrupt other member and playback notifications. | Sends and DMs are handled independently, with sanitized failures. [Player events](src/music/player-events.js) · [Member events](src/events/guildMemberAdd.js) |
| 9 | Slash commands were not registered when the bot joined a server. | Every online join attempts registration independently of the one-time setup prompt. [Guild command registration](src/events/guildCreate.js#L40) |
| 10 | YouTube playback required cookie configuration. | Extraction no longer reads `COOKIE_TXT` or passes cookie flags. Videos that require authentication may fail. [yt-dlp invocation](src/music/youtube.js#L31) · [Tests](test/youtube-timeout.test.js) |
| 11 | YouTube extraction could occupy a command indefinitely. | URL and playlist work has a 60-second deadline, with subprocess timeouts up to 15 seconds and partial-result reporting. [Queue handling](src/music/youtube-playback.js#L46) · [Tests](test/youtube-timeout.test.js) |
| 12 | The YouTube format filter rejected playable non-Opus audio. | Playback prefers audio-only Opus, accepts other audio-only formats, and falls back to combined audio and video. [Format selection](src/music/youtube.js#L49) · [Tests](test/youtube-formats.test.js) |
| 13 | Failed enqueue attempts could leave stale track metadata. | Enqueue cleanup clears metadata that the track-add event did not consume. [Enqueue cleanup](src/music/youtube-playback.js#L98) |
| 14 | `/play` accepted conflicting options and could load extractors before reporting invalid input. | The command requires exactly one option, validates it before extractor loading, and awaits its error reply. [Validation](src/commands/play.js#L60) · [Tests](test/youtube-timeout.test.js) |
| 15 | Setup instructions were incomplete. | The [README](README.md) covers setup, configuration, commands, Docker, and troubleshooting. |
| 16 | Startup configuration failures were hard to diagnose. | Startup validates `TOKEN`, deployment validates `DISCORD_APPLICATION_ID`, login failures provide safe guidance, and the client requests only used intents. [Configuration](src/config.js#L6) · [Intents and login](src/index.js#L15) |
| 17 | The test script was a placeholder. | The project uses Node's test runner and has offline tests for settings, events, commands, and playback helpers. [Test script](package.json#L11) · [Tests](test) |
| 18 | Docker builds could install different dependencies and yt-dlp versions. | The [Dockerfile](Dockerfile) pins Node by digest, runs `npm ci`, and verifies the pinned yt-dlp download before execution. [Upgrade procedure](README.md#docker) |
| 19 | Onboarding silently skipped the owner DM because Discord.js lacks `guild.owner`. | The [fallback](src/events/guildCreate.js#L52) calls `guild.fetchOwner()` only when no channel is available. [Tests](test/guild-create.test.js) cover channel priority, successful delivery, and sanitized lookup and DM failures. |

## Follow-up review

- The onboarding channel selector uses Discord’s channel picker, including on servers with over 25 channels. The client accepts uncached member departures.
- Song searches and YouTube playback recheck voice access under the same queue lock. Pause and resume check the operation result.
- Playlist processing counts invalid entries as failures. Video validation checks supported paths and exact IDs. Extraction ignores local yt-dlp configuration.
- Deployment and saved settings validate unsigned 64-bit Discord IDs, including legacy channel values.

## Known limitations

- Debian APT packages, including Python, can change between builds. The yt-dlp checksum covers only that executable. FFmpeg and Opus install scripts can fetch binaries without project-pinned checksums.
- The YouTube deadline applies after Discord acknowledges the command. Voice connection or playback startup can finish after the deadline. A stalled startup can hold the queue lock, but a timed-out request cannot enqueue another track. [Queue handling](src/music/youtube-playback.js)
- [Onboarding](src/events/guildCreate.js) records the attempt before delivery. If owner lookup or delivery fails, the bot logs the failure without retrying. Admins can still use `/setup announcements`.
- The first 10 playlist entries are processed in order. The [play command](src/commands/play.js) reports queued, failed, and skipped entries.

## Pending verification

- Build a clean Docker image and check voice playback with Discord Player, Discord VoIP and `@snazzah/davey` from the [lockfile](package-lock.json).
- Verify command registration, playback, onboarding, and member events in a Discord test server. Check the owner DM with no sendable channel.

## Regression checks

- Phase 1. Immediate stream failures now reject the matching playback request. `test/playback-startup.test.js` exercises Discord Player offline.
- Phase 2. `/exit` cancels pending requests in that guild. `test/youtube-timeout.test.js` covers delayed search, authorization, and fresh playback.
- Phase 3. Video and playlist extraction explicitly enable Node. The pinned yt-dlp detected Node in an offline empty-batch probe. Docker verification is pending.
- Phase 4. `test/song-validation.test.js` covers colon-separated titles, bare domains, Discord-wrapped links, and extractor prefixes.
- Phase 5. The picker defers privately before saving. `test/guild-create.test.js` checks delayed writes and failed persistence.
- Phase 6. Explicit `--sync-guilds` updates named servers independently. `test/command-deployment.test.js` checks mocked REST requests and failures.
- Phase 7. `test/node-version.test.js` checks the Node.js 22.12 minimum in the manifest and lockfile against locked voice dependencies.

## Verification status after remediation

All 80 offline tests passed across ten individual files on Node.js 22.23.4. Syntax checks and independent review passed.

| Status | Original findings | Follow-up phases |
| --- | --- | --- |
| Verified offline through tests or inspection | 1, 3, 5–7, 13–17 | 1, 2, 4, 5, 7 |
| Offline checks passed, live Discord or media verification pending | 4, 8–12, 19 | 3, 6 |
| Image configuration inspected, clean build pending | 2, 18 | 3 |

For phase 6, test sync in an explicitly selected test server. Confirm unrelated commands remain unchanged.
