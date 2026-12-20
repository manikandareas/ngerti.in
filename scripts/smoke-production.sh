#!/usr/bin/env bash
# Exercise the shipped single-org stack on an isolated Docker runner.
set -euo pipefail
personal=0
if [ "${1:-}" = --personal ]; then personal=1; shift; fi
case "${1:-}" in
  ""|--config-only) ;;
  *) echo "Usage: $0 [--personal] [--config-only]" >&2; exit 2 ;;
esac
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [ -n "${COMPOSE_BUNDLE:-}" ]; then
  tar -xzf "$COMPOSE_BUNDLE" -C "$work"
  cd "$work/deploy/production"
else
  cp deploy/production/{.env.example,*.sh,docker-compose.yml,Caddyfile} "$work/"
  cd "$work"
fi
# Ignore any operator overrides. Exercise the non-interactive default.
unset COMPOSE_PROFILES COMPOSE_FILE COMPOSE_ENV_FILES NGERTIIN_INSTANCE_MODE
unset USE_TRAEFIK_OVERLAY ORG_RUNTIME_PROFILE CLOUD_COMPUTERS_PROFILE USER_SANDBOX_PROFILE
project="ngertiin-smoke-$(openssl rand -hex 6)"
export COMPOSE_PROJECT_NAME="$project"
NGERTIIN_PERSONAL_ONLY="$personal" ./init-env.sh </dev/null
# Use test-only DNS names and an internal CA. Never request public certificates.
sed -i.bak -e 's/^NGERTIIN_APP_HOST=.*/NGERTIIN_APP_HOST=app.test/' \
  -e 's/^NGERTIIN_FILES_HOST=.*/NGERTIIN_FILES_HOST=files.test/' \
  -e 's/^ACME_EMAIL=.*/ACME_EMAIL=admin@example.org/' \
  -e 's/^RESEND_API_KEY=.*/RESEND_API_KEY=re_smoketest/' \
  -e 's/^NGERTIIN_EMAIL_FROM=.*/NGERTIIN_EMAIL_FROM=test@example.org/' .env
chmod 600 .env
sed -i.bak 's/email {[$]ACME_EMAIL}/local_certs/' Caddyfile
# Keep even the temporary web server off public interfaces.
sed -i.bak -e '/^      - 80:80$/d' -e '/^      - 443:443\/udp$/d' \
  -e 's/^      - 443:443$/      - "127.0.0.1::443"/' \
  -e '/^      - 127.0.0.1:.*:8080$/c\
      - "127.0.0.1::8080"
' docker-compose.yml
# Use exactly the generated values, even if the shell has its own image pins.
. ./load-env.sh
load_dotenv_file .env
./preflight.sh
[[ "$NGERTIIN_INSTANCE_MODE" == single_org ]]
[[ "$COMPOSE_PROJECT_NAME" == "$project" ]]
grep -q 'local_certs' Caddyfile
docker compose config --format json | jq -e --arg personal "$personal" '
  .name == env.COMPOSE_PROJECT_NAME and
  (.services | keys) == (["backend","docker-socket-proxy","mongo","redis","rustfs","web"] +
    (if $personal == "1" then [] else ["org-runtime"] end) | sort) and
  .services.backend.image == env.NGERTIIN_BACKEND_IMAGE and
  .services.web.image == env.NGERTIIN_WEB_IMAGE and
  (if $personal == "1" then .services.backend.environment.NGERTIIN_ORG_RUNTIME_URL == ""
    else .services["org-runtime"].image == env.NGERTIIN_CLOUD_COMPUTER_IMAGE end) and
  .services.backend.environment.NGERTIIN_CLOUD_COMPUTER_IMAGE == env.NGERTIIN_CLOUD_COMPUTER_IMAGE and
  all(.services[].ports[]?; .host_ip == "127.0.0.1")
' >/dev/null
revision=$NGERTIIN_IMAGE_REVISION
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
[[ "$NGERTIIN_RUNTIME_IMAGE" =~ @sha256:[0-9a-f]{64}$ ]]
echo "Fresh single-org configuration passed for $NGERTIIN_IMAGE_VERSION ($revision)."
if [ "${1:-}" = --config-only ]; then exit 0; fi

# The standalone Codex runtime is distributed but not started by single_org.
docker pull --quiet "$NGERTIIN_RUNTIME_IMAGE"
docker compose pull --quiet
for image in "$NGERTIIN_BACKEND_IMAGE" "$NGERTIIN_WEB_IMAGE" "$NGERTIIN_RUNTIME_IMAGE" "$NGERTIIN_CLOUD_COMPUTER_IMAGE"; do
  actual=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")
  if [ "$actual" != "$revision" ]; then
    echo "Revision mismatch for $image: expected $revision, got $actual" >&2
    exit 1
  fi
done
trap 'docker compose -p "$project" down --volumes --remove-orphans; rm -rf "$work"' EXIT
docker compose up -d --wait --wait-timeout 300 || { docker compose ps -a; exit 1; }
port=$(docker compose port web 443)
probe() {
  curl --noproxy '*' --resolve "$1:${port##*:}:127.0.0.1" --max-time 15 -kfsS "https://$1:${port##*:}$2"
}
probe app.test / > index.html
grep -qi '<html' index.html
probe app.test /health/ready | jq -e --arg personal "$personal" '
  .status == "ok" and .cloudComputers.status == "ready" and
  (if $personal == "1" then .orgRuntime == null else .orgRuntime.status == "ready" end)
'
probe app.test /health/redis | jq -e '.status == "ok"'
probe files.test /health >/dev/null
echo "Fresh single-org installation passed (personal=$personal)."
