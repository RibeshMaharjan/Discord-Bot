# Discord Bot

## Project Overview

This bot runs as a long-lived Discord Gateway client. It handles slash commands for voice playback and posts announcements when members join or leave a Discord server.

## Tech Stack and Tools

- JavaScript ES modules on Node.js 22 or later.
- `discord.js` for the Gateway client, slash commands, and Discord REST calls.
- `discord-player` and `@discord-player/extractor` for playback, queues, and media sources.
- `@distube/yt-dlp` and `@distube/ytdl-core` for YouTube extraction and URL validation. Audio dependencies include `ffmpeg-static` and `@discordjs/opus`.

## Project Structure

```text
Discord-Bot/
├── src/
│   ├── index.js                 # Start the client and wire the command and event handlers
│   ├── config.js                # Read and validate environment settings
│   ├── load-commands.js         # Discover commands for startup and deployment
│   ├── commands/                # One module per slash command
│   ├── events/                  # Discord interactions and member join/leave events
│   └── music/
│       ├── player-events.js     # Track metadata and playback notifications
│       └── youtube.js           # YouTube URL validation and yt-dlp subprocess
├── deploy-commands.js           # Register slash command definitions via Discord REST
├── Dockerfile
├── package.json
├── package-lock.json
├── README.md
└── ISSUES.md                    # Known issues and follow-up work
```

## Development Guidelines

- Keep startup and event registration in `src/index.js`. Put each Discord Gateway handler in `src/events/` and keep player listeners in `src/music/player-events.js`.
- Keep slash command modules directly under `src/commands/` so the shared loader finds them. Export a default object with `data` and `execute({ interaction })`.
- Match the existing formatting, use strict equality, and validate input at module boundaries. Handle errors explicitly.
- Keep changes focused and preserve unrelated working-tree changes. The user handles commits and pushes.

## Environment and Commands

| Variable                      | Used for                                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| `TOKEN`                       | Required for bot startup and slash command registration.                                  |
| `DISCORD_APPLICATION_ID`      | Required for slash command registration.                                                  |
| `DISCORD_GUILD_ID`            | Optional server ID for guild-scoped registration. Leave it unset for global registration. |
| `YTDLP_DIR`, `YTDLP_FILENAME` | Optional overrides for the yt-dlp executable.                                             |

Keep bot tokens and any media credentials out of source control and logs. Check Discord voice-channel permissions and configure the Server Members intent when testing member events.

- `bun run dev` starts the bot in watch mode using a local `.env` file.
- `bun run start` starts the bot with the Node.js entry point used by Docker.
- `bun run deploy-commands` replaces the slash command list for the configured guild or global scope. Run it when command definitions change. Ask before running it against Discord.

## Verification

Use `node --check <file>` for syntax checks and exercise the changed command or event with targeted offline checks where possible. Run individual offline test files with `node test/<name>.test.js`. Live playback and member event checks require a Discord test server. Leave bot startup, Docker builds, and other long-running commands to the user.

See [ISSUES.md](ISSUES.md) for known playback, permissions, and deployment issues.
