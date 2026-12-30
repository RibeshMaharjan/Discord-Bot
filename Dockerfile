# Keep native compilation tools out of the runtime image.
FROM node:22.24.0-bookworm@sha256:9e8b1147e80ab337b0f2f41bfac690fea276ca07260da6131096cee403152d63 AS dependencies

WORKDIR /app
COPY package.json package-lock.json ./

# Install locked dependencies and verify the pinned yt-dlp release.
RUN YTDLP_URL=https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp npm ci \
    && echo '64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf  node_modules/@distube/yt-dlp/bin/yt-dlp' | sha256sum -c -

FROM node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e
WORKDIR /app

# The Linux yt-dlp executable needs Python and trusted certificates for HTTPS.
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates

COPY --from=dependencies /app/node_modules ./node_modules
RUN node_modules/@distube/yt-dlp/bin/yt-dlp --version \
    && node_modules/@distube/yt-dlp/bin/yt-dlp --ignore-config --js-runtimes "node:$(command -v node)" \
        --verbose --simulate --batch-file - </dev/null 2>&1 | grep -E 'JS runtimes: .*node-[0-9]' \
    && node -e "require('@discordjs/opus')" \
    && node_modules/ffmpeg-static/ffmpeg -version

# Copy the rest of the project files
COPY . .

# Expose the port your app runs on (if needed)
EXPOSE 3000

# Start your bot application
CMD ["node", "src/index.js"]
