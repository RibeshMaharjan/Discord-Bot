# Keep native compilation tools out of the runtime image.
FROM node:22.24.0-bookworm@sha256:9e8b1147e80ab337b0f2f41bfac690fea276ca07260da6131096cee403152d63 AS dependencies

WORKDIR /app
COPY package.json package-lock.json ./

# Install locked dependencies and verify the pinned yt-dlp release.
RUN --mount=type=cache,target=/root/.npm \
    YTDLP_URL=https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp npm ci --omit=dev \
    && echo '64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf  node_modules/@distube/yt-dlp/bin/yt-dlp' | sha256sum -c -

FROM node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e
WORKDIR /app
ENV NODE_ENV=production

# The Linux yt-dlp executable needs Python and trusted certificates for HTTPS.
RUN --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates

COPY --from=dependencies /app/node_modules ./node_modules
RUN install -d -m 0700 -o node -g node /app/data
USER node

# Listing impersonation targets checks Node detection without opening a media URL.
RUN --network=none node_modules/@distube/yt-dlp/bin/yt-dlp --version \
    && { output=$(node_modules/@distube/yt-dlp/bin/yt-dlp --ignore-config \
            --js-runtimes "node:$(command -v node)" --verbose --list-impersonate-targets 2>&1) \
        && printf '%s\n' "$output" | grep -E 'JS runtimes: .*node-[0-9]' \
        || { printf '%s\n' "$output" >&2; exit 1; }; } \
    && node -e "require('@discordjs/opus'); require('@snazzah/davey'); require('discord-voip')" \
    && node_modules/ffmpeg-static/ffmpeg -version

COPY package.json deploy-commands.js ./
COPY src/ ./src/
RUN --network=none node --check deploy-commands.js \
    && find src -type f -name '*.js' -exec sh -ec 'for file do node --check "$file"; done' sh {} +

# The Discord Gateway client uses outbound connections only.
CMD ["node", "src/index.js"]
