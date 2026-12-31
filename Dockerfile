FROM node:22-bookworm AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -m 0700 -o node -g node /app/data
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json deploy-commands.js ./
COPY src/ ./src/
USER node
CMD ["node", "src/index.js"]
