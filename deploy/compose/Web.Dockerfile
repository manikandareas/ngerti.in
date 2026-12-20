FROM node:22.23.5-bookworm-slim AS renderer
COPY --from=oven/bun:1.4.3 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /source/apps/web

COPY apps/web/package.json apps/web/bun.lock apps/web/bunfig.toml ./
RUN bun install --frozen-lockfile --ignore-scripts

COPY apps/web/index.html apps/web/vite.workspace.config.ts apps/web/postcss.config.js apps/web/tailwind.config.js apps/web/tsconfig*.json ./
COPY apps/web/src ./src
COPY apps/web/public ./public
COPY apps/web/host ./host
COPY apps/web/shared ./shared
COPY packages/design-tokens /source/packages/design-tokens
COPY packages/pixel-avatar /source/packages/pixel-avatar

RUN bun x --no-install vite build --config vite.workspace.config.ts

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
RUN apk upgrade --no-cache
COPY deploy/compose/Caddyfile /etc/caddy/Caddyfile
COPY --from=renderer /source/apps/web/dist-workspace /srv/web
