FROM node:22.23.5-bookworm-slim AS renderer
WORKDIR /source/apps/desktop

COPY apps/desktop/package.json apps/desktop/pnpm-lock.yaml apps/desktop/.npmrc ./
COPY apps/desktop/patches ./patches
RUN corepack pnpm install --frozen-lockfile --ignore-scripts

COPY apps/desktop/index.html apps/desktop/vite.workspace.config.ts apps/desktop/postcss.config.js apps/desktop/tailwind.config.js apps/desktop/tsconfig*.json ./
COPY apps/desktop/src ./src
COPY apps/desktop/public ./public
COPY apps/desktop/electron ./electron
COPY apps/desktop/shared ./shared
COPY packages/design-tokens /source/packages/design-tokens
RUN corepack pnpm exec vite build --config vite.workspace.config.ts

FROM caddy:2.10.2-alpine
COPY deploy/compose/Caddyfile /etc/caddy/Caddyfile
COPY --from=renderer /source/apps/desktop/dist-workspace /srv/web
