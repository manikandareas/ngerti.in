ARG SERVER_IMAGE=scratch
FROM ${SERVER_IMAGE} AS backend
FROM node:24.18.0-bookworm-slim AS dashboard
COPY --from=oven/bun:1.4.3 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /source/apps/admin
COPY apps/admin/package.json apps/admin/bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY apps/admin/ ./
COPY --from=backend /app/src/lib/cloud-admin ../server/src/lib/cloud-admin
COPY --from=backend /app/node_modules/zod ../server/node_modules/zod
COPY apps/web/public/favicon.svg ../web/public/favicon.svg
COPY apps/web/src/styles/transitions-root.css ../web/src/styles/transitions-root.css
COPY packages/design-tokens /source/packages/design-tokens
RUN bun run build

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS proxy
FROM backend
COPY --from=dashboard /source/apps/admin/dist /admin/dist
COPY --from=proxy /usr/bin/caddy /usr/local/bin/caddy
COPY --chmod=0755 deploy/vps/docker/admin.sh /usr/local/bin/start-admin
CMD ["start-admin"]
