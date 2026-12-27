#!/bin/sh
# The owner API only accepts loopback connections. Keep TLS in its namespace.
set -eu
caddy run --config /etc/caddy/Caddyfile &
proxy=$!
bun --no-env-file scripts/cloud-admin.ts serve &
owner=$!
trap 'kill "$owner" "$proxy" 2>/dev/null || true; wait' EXIT
trap 'exit 0' INT TERM
wait -n
