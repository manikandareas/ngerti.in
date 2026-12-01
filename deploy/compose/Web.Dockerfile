FROM node:22.23.5-bookworm-slim AS renderer
WORKDIR /source/apps/web

COPY apps/web/package.json apps/web/pnpm-lock.yaml apps/web/.npmrc ./
COPY apps/web/patches ./patches
RUN corepack pnpm install --frozen-lockfile --ignore-scripts

COPY apps/web/index.html apps/web/pixel-avatars.html apps/web/vite.workspace.config.ts apps/web/postcss.config.js apps/web/tailwind.config.js apps/web/tsconfig*.json ./
COPY apps/web/src ./src
COPY apps/web/public ./public
COPY apps/web/electron ./electron
COPY apps/web/shared ./shared
COPY packages/design-tokens /source/packages/design-tokens
COPY packages/pixel-avatar /source/packages/pixel-avatar

RUN corepack pnpm exec vite build --config vite.workspace.config.ts

FROM caddy:2.10.2-alpine
COPY deploy/compose/Caddyfile /etc/caddy/Caddyfile
COPY --from=renderer /source/apps/web/dist-workspace /srv/web
