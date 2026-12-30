# Discord Bot

A Discord bot for voice playback, queue controls, and member join and leave announcements.

## Requirements

- Git to clone the repository.
- For local use, Node.js 22.12 or later, npm 9 or later for installation, and Bun to run scripts.
- For container use, Docker with a running daemon.
- Python 3 on Linux for the managed `yt-dlp` binary. The Docker image installs Python.
- A Discord application and bot token.

The project includes managed FFmpeg and Opus dependencies. No separate FFmpeg install is needed for the standard setup.

## Discord application setup

Create an application in the [Discord Developer Portal](https://discord.com/developers/applications), add a bot, and copy its token. Keep the token private. Under **Bot**, enable the **Server Members Intent** so join and leave announcements can work. The bot does not need the Message Content Intent.

Invite the bot using the OAuth2 URL Generator with the `bot` and `applications.commands` scopes. Grant permissions to view channels, send messages, embed links, connect to voice, and speak. The bot needs **View Channel** and **Send Messages** in the announcement channel. `/setup announcements` is limited to members with **Manage Server**.

## Install and configure

Clone the repository and enter the project directory.

```sh
git clone https://github.com/RibeshMaharjan/Discord-Bot.git
cd Discord-Bot
```

For local setup on Ubuntu or Debian, install Python 3 for `yt-dlp` and verify the installation. Docker users can skip this step.

```sh
sudo apt update
sudo apt install python3
python3 --version
```

For local use, install the locked dependencies. Docker users can skip this step.

```sh
npm ci
```

Create a `.env` file in the project root for local or Docker use.

```dotenv
TOKEN=replace_with_bot_token
DISCORD_APPLICATION_ID=replace_with_application_id
# Optional. Omit this line for global command registration.
# DISCORD_GUILD_ID=replace_with_server_id
# Optional yt-dlp executable location overrides.
# YTDLP_DIR=/path/to/directory
# YTDLP_FILENAME=yt-dlp
```

Startup requires only `TOKEN`. Manual command deployment also requires the numeric `DISCORD_APPLICATION_ID` from the Developer Portal. For testing, uncomment `DISCORD_GUILD_ID` and enter your server ID. Enable Developer Mode in Discord and right-click the server to copy its ID. Do not commit `.env` or share its contents.

YouTube playback ignores local yt-dlp configuration and needs no cookies. Videos that require account authentication may fail to play.

## Register commands

For local installs, run the deployment script after inviting the bot and whenever command definitions change. Docker users can use the container command below.

```sh
bun run deploy-commands
```

With `DISCORD_GUILD_ID` set, this replaces the command list for that server. If the variable is omitted, it replaces the global command list. Global command updates can take time to appear. Each time it joins a server while online, the bot also attempts server-specific registration independently of this setting.

Global updates leave existing server copies unchanged. After a global update, refresh those copies using explicit server IDs.

```sh
bun run deploy-commands --sync-guilds 123456789012345678,234567890123456789
```

This mode uses only the listed servers, regardless of `DISCORD_GUILD_ID`. It edits existing slash commands with matching names. It never creates or deletes commands. Use ordinary server deployment for additions, removals, or renames. A failed server is reported separately. Other servers continue, and the process exits unsuccessfully if any server failed.

## Run locally

Use watch mode for development.

```sh
bun run dev
```

For a regular start, run the following instead.

```sh
bun run start
```

Join a voice channel and use `/play` with exactly one of `song`, `url`, or `playlist`. Playback requires the bot to have **Connect** and **Speak** in that voice channel.

## Playback commands

| Command | Action |
| --- | --- |
| `/play song:<title>` | Search by title. |
| `/play url:<link>` | Queue a YouTube video. |
| `/play playlist:<link>` | Attempt the first 10 playlist entries in order. |
| `/pause` | Pause or resume playback. |
| `/skip` | Skip the current track. |
| `/queue` | Browse queued tracks. |
| `/nowplaying` | Show the current track. |
| `/exit` | Leave the voice channel. |

## Member announcements

Run `/setup announcements channel:#welcome` in the server with **Manage Server**. Select a text or announcement channel where the bot can view and send messages. Run the command again to change the selection.

Join and leave announcements and welcome and goodbye DMs are disabled until a channel is selected. If the server used the previous built-in channel, choose a channel once after deployment.

When the bot joins a server while online, it attempts to post a one-time channel selector. Members with Manage Server can select a text or announcement channel there, or use `/setup announcements`. If no channel is available, it attempts to DM the server owner.

Selections are stored in `data/announcement-channels.json`. Run one bot process per settings file. Keep this file on persistent storage when deploying.

## Docker

Docker uses Node.js 22.24.0 in both stages. The [Bookworm build stage](https://github.com/docker-library/repo-info/blob/master/repos/node/remote/22.24.0-bookworm.md) runs `npm ci` with install scripts enabled. The [Bookworm Slim runtime](https://github.com/docker-library/repo-info/blob/master/repos/node/remote/22.24.0-bookworm-slim.md) copies the installed dependencies without the compiler toolchain. Both stages use pinned multi-platform image digests.

The build sets `YTDLP_URL` so the package installer downloads [yt-dlp 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) and verifies the download with SHA-256. Python runs that executable. The runtime stage installs Python and CA certificates from Debian, so their versions can change. It runs yt-dlp and FFmpeg version checks and loads the native Opus module. The locked `ffmpeg-static` package defaults to FFmpeg build `b6.0`.

Build the image from the project root.

```sh
docker build -t discord-bot .
```

Check the registration scope in `.env` before replacing the command list. Run this once for deployment and again when definitions change.

```sh
docker run --rm --env-file .env discord-bot node deploy-commands.js
```

Start the bot with a writable volume so announcement settings survive container replacement.

```sh
docker run -d --name discord-bot --env-file .env -v discord-bot-data:/app/data discord-bot
```

### Updating Docker versions

- Keep both Node tags on the same release and Debian version. Update each digest from the corresponding official image index.
- Update the yt-dlp URL and SHA-256 together using the release asset metadata. Local `npm ci` uses the installer default unless you supply an override.
- Review lockfile changes for native dependencies. Run `docker build --no-cache -t discord-bot .` and check voice playback in a test server before deployment.

## Troubleshooting

- **Bot does not start** — Follow the startup message. For an invalid token, check `TOKEN` and confirm it belongs to the bot application. For a connection or intent error, check network access and enable Server Members Intent in the Developer Portal.
- **Commands are missing** — Run `bun run deploy-commands` with the intended application ID and optional server ID.
- **Member announcements do not arrive** — Enable Server Members Intent and choose a channel with `/setup announcements`.
- **Playback cannot join or speak** — Check the bot's Connect and Speak permissions in the voice channel.
- **YouTube extraction fails** — Check Python 3 on Linux. The bot enables its Node.js executable for YouTube challenges. Custom yt-dlp binaries must support `--js-runtimes` and include the EJS scripts.
- **Docker loses announcement settings** — Keep the `/app/data` volume attached to the container.

See [ISSUES.md](ISSUES.md) for known playback, permission, and deployment issues.
