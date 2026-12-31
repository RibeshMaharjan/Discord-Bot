# Discord Bot

A Discord bot for voice playback, queue controls, and member join and leave announcements.

## Requirements

- Git to clone the repository.
- For local use, Node.js 22.12 or later, npm 9 or later for installation, and Bun to run scripts.
- For container use, Docker with a running daemon and Docker Compose.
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
# Optional structured log level (default: info).
# LOG_LEVEL=info
```

Startup requires only `TOKEN`. Logs are JSON records, and credential fields are redacted. Manual command deployment also requires the numeric `DISCORD_APPLICATION_ID` from the Developer Portal. For testing, uncomment `DISCORD_GUILD_ID` and enter your server ID. Enable Developer Mode in Discord and right-click the server to copy its ID. Do not commit `.env` or share its contents.

YouTube playback ignores local yt-dlp configuration and needs no cookies. Videos that require account authentication may fail to play.

## Logging

Pino writes one JSON record per line to stdout. Docker collects these records.
Use `docker compose logs -f bot` to follow them.

Set `LOG_LEVEL` to the minimum severity. The default is `info`.
Invalid values produce a warning and fall back to `info`.

- `info` reports successful interactions, Discord readiness, successful command deployments and clean shutdowns.
- `warn` covers expected command failures, connection problems, missing bot permissions, blocked DMs and recoverable timeouts.
- `error` covers unexpected command, event, playback, extraction and Discord API failures.
- `fatal` covers unrecoverable startup, login, configuration and shutdown failures.
- `debug` adds connection recovery details. Pino also accepts `trace` and `silent`.

The interaction dispatcher writes one completion record per handled command or component.
A handler that sends an explanatory reply and returns normally counts as successful.
`replyOutcome` distinguishes `completed`, `deferred`, and `none`.
The duration includes waiting for the handler and any error reply. Matching player failures appear in the
completion record. Independent player failures have their own records.

Example completion record with standard process and timestamp fields omitted.
```json
{"level":"info","event":"interaction.completed","interactionId":"123456789","guildId":"987654321","commandName":"play","outcome":"success","replyOutcome":"completed","durationMs":27,"msg":"Interaction completed"}
```

The bot omits command arguments, member names, track details, URLs, raw errors and subprocess output.
Pino also redacts configured credential fields. Test entry points and `NODE_ENV=test` silence the logger.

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

Docker uses Node.js 22 on Debian Bookworm. The build stage runs `npm ci --omit=dev`, and the slim runtime runs the bot as `node` (UID 1000). The build stage supplies tools for native dependencies, while the runtime includes Python and CA certificates for yt-dlp.

The `@distube/yt-dlp` install script selects and downloads yt-dlp during dependency installation. Fresh builds can receive a newer release. Docker may reuse its dependency layer until package manifests change. The application passes Node.js to yt-dlp for YouTube extraction.

### Run with Compose

From the project root, configure `.env` and create the named volume for a fresh install. Follow the migration steps below if switching from a previous root-run container.

```sh
docker volume create discord-bot-data
docker compose up -d --build
docker compose logs -f bot
```

Check the registration scope in `.env` before replacing the command list. Run this once for deployment and again when definitions change.

```sh
docker compose run --rm bot node deploy-commands.js
```

Use `docker compose down` to stop the bot. Compose keeps the external `discord-bot-data` volume across container replacements. Run one bot per settings volume. Compose restarts the bot after unexpected exits and gives it 30 seconds to shut down when stopped.

### Reuse an existing volume

Stop the previous bot and build the new image with `docker compose build`. Back up the volume from a directory where you can safely keep the archive. The shell command refuses to overwrite an existing backup.

```sh
(set -C; docker run --rm --network none --user 0:0 --entrypoint tar \
  --mount type=volume,src=discord-bot-data,dst=/app/data,readonly \
  discord-bot -C /app/data -cf - . > discord-bot-data-backup.tar)
tar -tf discord-bot-data-backup.tar
```

After confirming the backup, check access using the image's default user.

```sh
docker run --rm --network none --entrypoint sh \
  --mount type=volume,src=discord-bot-data,dst=/app/data \
  discord-bot -ec '
    id
    stat -c "%u:%g %a %n" /app/data
    test -x /app/data
    test -w /app/data
    if [ -e /app/data/announcement-channels.json ]; then
      stat -c "%u:%g %a %n" /app/data/announcement-channels.json
      [ -r /app/data/announcement-channels.json ]
    fi'
```

If the previous root-run container left the directory or settings file inaccessible, repair them once.

```sh
docker run --rm --network none --user 0:0 --entrypoint sh \
  --mount type=volume,src=discord-bot-data,dst=/app/data \
  discord-bot -ec '
    chown node:node /app/data
    chmod 0700 /app/data
    if [ -f /app/data/announcement-channels.json ]; then
      chown node:node /app/data/announcement-channels.json
      chmod 0600 /app/data/announcement-channels.json
    fi'
```

Repeat the access check, then start the bot with `docker compose up -d`.

### Updating Docker versions

- Review lockfile changes for native dependencies. Rebuild with `docker build --pull --no-cache -t discord-bot .` and check voice playback in a test server before deployment.
- On a test deployment, run `docker compose exec bot id -u` and expect `1000`. Set an announcement channel and force-recreate the test container to verify persistence. Use a separate named volume to check fresh-install behavior.
- Stop the test service during playback and check its logs for graceful cleanup. Test the restart policy after an unexpected process exit.

## Troubleshooting

- **Bot does not start** — Follow the startup message. For an invalid token, check `TOKEN` and confirm it belongs to the bot application. For a connection or intent error, check network access and enable Server Members Intent in the Developer Portal.
- **Commands are missing** — Run `bun run deploy-commands` with the intended application ID and optional server ID.
- **Member announcements do not arrive** — Enable Server Members Intent and choose a channel with `/setup announcements`.
- **Playback cannot join or speak** — Check the bot's Connect and Speak permissions in the voice channel.
- **YouTube extraction fails** — Check Python 3 on Linux. The bot enables its Node.js executable for YouTube challenges. Custom yt-dlp binaries must support `--js-runtimes` and include the EJS scripts.
- **Docker loses announcement settings** — Keep the `/app/data` volume attached to the container.

See [ISSUES.md](ISSUES.md) for known playback, permission, and deployment issues.
