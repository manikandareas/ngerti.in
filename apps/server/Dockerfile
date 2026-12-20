# syntax=docker/dockerfile:1.7

# --- deps: install production deps using the lockfile ----------------------
FROM oven/bun:1.4.3-alpine AS deps
WORKDIR /app
COPY apps/server/package.json apps/server/bun.lock ./
COPY apps/server/patches ./patches
RUN bun install --frozen-lockfile --production

# --- runtime: copy deps + source, run with bun -----------------------------
FROM oven/bun:1.4.3-alpine AS runtime
RUN apk upgrade --no-cache
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000

COPY --from=deps /app/node_modules ./node_modules
COPY apps/server/package.json ./package.json
COPY apps/server/tsconfig.json ./tsconfig.json
COPY apps/server/src ./src
COPY packages/pixel-avatar /packages/pixel-avatar

COPY apps/cli/install.sh /cli/install.sh
COPY apps/server/scripts ./scripts
COPY --chmod=0755 apps/server/bin/ngertiin-admin /usr/local/bin/ngertiin-admin

# Drop privileges. The oven/bun image ships with the `bun` user (uid 1000).
USER bun

EXPOSE 3000
CMD ["bun", "run", "src/index.ts"]
