#!/usr/bin/env bash
# Production preflight check (P1.01 / P1.04). Validates .env permissions,
# required production secrets, immutable image digests, and Compose syntax
# without printing any secret values.
set -euo pipefail

cd "$(dirname "$0")"

ENV_FILE="${1:-.env}"
COMPOSE_ARGS=(-f docker-compose.yml)
if [ "${USE_TRAEFIK_OVERLAY:-0}" = "1" ]; then
  COMPOSE_ARGS+=(-f docker-compose.traefik.yml)
fi
if [ "${ORG_RUNTIME_PROFILE:-0}" = "1" ]; then
  COMPOSE_ARGS+=(--profile org-runtime)
fi
if [ "${CLOUD_COMPUTERS_PROFILE:-${USER_SANDBOX_PROFILE:-0}}" = "1" ]; then
  COMPOSE_ARGS+=(--profile cloud-computers)
fi

if [ ! -f "$ENV_FILE" ]; then
  echo "FAIL: $ENV_FILE not found (run ./init-env.sh first)" >&2
  exit 1
fi

errors=0
fail() {
  echo "FAIL: $1" >&2
  errors=$((errors + 1))
}

warn() {
  echo "WARN: $1" >&2
}

# A plain `docker compose up -d` only starts profiles listed in COMPOSE_PROFILES.
# Warns unless COMPOSE_PROFILES names the profile (or one of the other names it accepts).
warn_unless_default_profile() {
  local name
  for name in "$@"; do
    case ",${COMPOSE_PROFILES:-}," in *",$name,"*) return ;; esac
  done
  warn "$1 is enabled but missing from COMPOSE_PROFILES; start it with --profile $1"
}

# Check file permissions (must not be group/world readable).
perm="$(stat -c '%a' "$ENV_FILE" 2>/dev/null || stat -f '%Lp' "$ENV_FILE" 2>/dev/null || echo '')"
if [ -n "$perm" ] && [ "$perm" != "600" ] && [ "$perm" != "400" ]; then
  fail "$ENV_FILE permissions are $perm; expected 600 (run chmod 600 $ENV_FILE)"
fi

# shellcheck source=./load-env.sh
. ./load-env.sh
load_dotenv_file "$ENV_FILE"

require_non_empty() {
  local name="$1"
  local val="${!name:-}"
  if [ -z "$val" ]; then
    fail "$name must be set"
  fi
}

require_min_len() {
  local name="$1"
  local min="$2"
  local val="${!name:-}"
  if [ "${#val}" -lt "$min" ]; then
    fail "$name must be at least $min characters"
  fi
}

require_digest_image() {
  local name="$1"
  local val="${!name:-}"
  if [ -z "$val" ]; then
    fail "$name must be set"
    return
  fi
  if ! [[ "$val" =~ ^[^@[:space:]]+@sha256:[0-9a-f]{64}$ ]]; then
    fail "$name must be pinned to an immutable @sha256: digest"
  fi
}

require_hostname() {
  local name="$1"
  local val="${!name:-}"
  if [ -z "$val" ]; then
    fail "$name must be set"
    return
  fi
  case "$val" in
    http://* | https://* | */* | *:* | localhost | 127.0.0.1)
      fail "$name must be a public DNS hostname without scheme or path"
      ;;
  esac
}

check_32byte_key() {
  local name="$1"
  local required="$2"
  local val="${!name:-}"
  if [ -z "$val" ]; then
    if [ "$required" = "1" ]; then
      fail "$name must be set (32-byte base64 or 64-hex key)"
    fi
    return
  fi
  if printf '%s' "$val" | grep -Eq '^[0-9a-fA-F]{64}$'; then
    return
  fi
  local bytes
  bytes="$(printf '%s' "$val" | openssl base64 -d -A 2>/dev/null | wc -c | tr -d ' ' || echo 0)"
  if [ "$bytes" != "32" ]; then
    fail "$name must decode to 32 bytes (64 hex chars or 32-byte base64)"
  fi
}

# The org runtime runs Pi from the cloud-computer image (C4); a single-agent runtime image has no Pi.
require_org_runtime_image() {
  if [ -n "${NGERTIIN_ORG_RUNTIME_IMAGE:-}" ]; then
    require_digest_image NGERTIIN_ORG_RUNTIME_IMAGE
  elif [ -n "${NGERTIIN_CLOUD_COMPUTER_IMAGE:-}" ]; then
    require_digest_image NGERTIIN_CLOUD_COMPUTER_IMAGE
  else
    fail "the org runtime runs the cloud-computer image: set NGERTIIN_CLOUD_COMPUTER_IMAGE (or NGERTIIN_ORG_RUNTIME_IMAGE to a cloud-computer digest)"
  fi
}

# Split topology: the runtime host only needs its image, key, and hostnames.
if [ "${RUNTIME_HOST_ONLY:-0}" = "1" ]; then
  require_org_runtime_image
  require_min_len NGERTIIN_ORG_RUNTIME_AUTH_KEY 32
  require_hostname NGERTIIN_RUNTIME_HOST
  require_hostname NGERTIIN_APP_HOST
  require_non_empty ACME_EMAIL
  if command -v docker >/dev/null 2>&1 &&
    ! docker compose --env-file "$ENV_FILE" -f docker-compose.runtime-host.yml config -q >/dev/null 2>&1; then
    fail "docker compose config failed for docker-compose.runtime-host.yml"
  fi
  [ "$errors" -eq 0 ] || { echo "Preflight failed with $errors error(s)." >&2; exit 1; }
  echo "PASS: runtime host preflight succeeded for https://${NGERTIIN_RUNTIME_HOST} (control plane https://${NGERTIIN_APP_HOST})."
  exit 0
fi

require_digest_image NGERTIIN_BACKEND_IMAGE
require_digest_image NGERTIIN_WEB_IMAGE

require_hostname NGERTIIN_APP_HOST
require_hostname NGERTIIN_FILES_HOST
if [ -n "${NGERTIIN_APP_HOST:-}" ] && [ "${NGERTIIN_APP_HOST:-}" = "${NGERTIIN_FILES_HOST:-}" ]; then
  fail "NGERTIIN_APP_HOST and NGERTIIN_FILES_HOST must be distinct hostnames"
fi

if [ "${USE_TRAEFIK_OVERLAY:-0}" != "1" ]; then
  require_non_empty ACME_EMAIL
fi

require_min_len MONGO_PASSWORD 24
require_min_len REDIS_PASSWORD 24
require_min_len S3_SECRET_KEY 32
require_min_len NGERTIIN_JWT_SECRET 32
check_32byte_key OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY 1
check_32byte_key DATABASE_CREDENTIAL_ENCRYPTION_KEY 0

# URL-safe Mongo password check so MONGODB_URI interpolation never breaks.
if printf '%s' "${MONGO_PASSWORD:-}" | grep -Eq '[^A-Za-z0-9._~-]'; then
  fail "MONGO_PASSWORD contains characters that require URI encoding; use hex/alphanumeric"
fi

# Production Email OTP requires both RESEND_API_KEY and NGERTIIN_EMAIL_FROM.
require_non_empty RESEND_API_KEY
require_non_empty NGERTIIN_EMAIL_FROM

if [ -n "${NGERTIIN_DEV_EMAIL_OTP_LOG:-}" ] || [ -n "${NGERTIIN_LOCAL_STACK:-}" ]; then
  fail "Remove development flags (NGERTIIN_DEV_EMAIL_OTP_LOG / NGERTIIN_LOCAL_STACK) from production .env"
fi

if [ -z "${NGERTIIN_INTERNAL_TOKEN_PRIVATE_KEY_BASE64:-}" ]; then
  warn "NGERTIIN_INTERNAL_TOKEN_PRIVATE_KEY_BASE64 is unset; conversation tokens will fall back to HS256"
else
  if ! printf '%s' "$NGERTIIN_INTERNAL_TOKEN_PRIVATE_KEY_BASE64" | openssl base64 -d -A 2>/dev/null | openssl pkey -check -noout >/dev/null 2>&1; then
    fail "NGERTIIN_INTERNAL_TOKEN_PRIVATE_KEY_BASE64 is not a valid base64-encoded PEM private key"
  fi
fi

if [ -z "${NGERTIIN_COMPOSIO_API_KEY:-}" ]; then
  warn "NGERTIIN_COMPOSIO_API_KEY is unset; Composio app connectors will remain disabled"
fi

case "${NGERTIIN_PERSONAL_ONLY:-0}" in
  0) ;;
  1)
    if [ "${NGERTIIN_INSTANCE_MODE:-}" != single_org ] || [ "${NGERTIIN_ORG_RUNTIME_ENABLED:-0}" != 0 ] ||
       [ "${ORG_RUNTIME_PROFILE:-0}" != 0 ] || [ -n "${NGERTIIN_ORG_RUNTIME_URL:-}" ] ||
       [ "${NGERTIIN_ORG_RUNTIME_REQUIRED:-false}" != false ] || [ "${COMPOSE_PROFILES:-}" != cloud-computers ]; then
      fail "Personal installs require single_org and only the cloud-computers profile, without an org runtime URL"
    fi
    ;;
  *) fail "NGERTIIN_PERSONAL_ONLY must be 0 or 1" ;;
esac

case "${NGERTIIN_INSTANCE_MODE:-multi_tenant}" in
  multi_tenant) ;;
  single_org)
    [ "${NGERTIIN_PERSONAL_ONLY:-0}" = 1 ] || [ -n "${NGERTIIN_ORG_RUNTIME_URL:-}" ] ||
      warn "single_org without org-runtime: members need their own computers until an admin connects one"
    if [ -n "${NGERTIIN_PRIMARY_TEAM_ID:-}" ] && ! [[ "${NGERTIIN_PRIMARY_TEAM_ID}" =~ ^[0-9a-f]{24}$ ]]; then
      fail "NGERTIIN_PRIMARY_TEAM_ID must be a 24-character hex org id"
    fi
    ;;
  *) fail "NGERTIIN_INSTANCE_MODE must be single_org or multi_tenant" ;;
esac

# Validate optional always-on Org VPS Runtime profile when enabled.
org_runtime_enabled=0
if [ "${NGERTIIN_ORG_RUNTIME_ENABLED:-0}" = "1" ] || [ "${ORG_RUNTIME_PROFILE:-0}" = "1" ]; then
  org_runtime_enabled=1
  COMPOSE_ARGS+=(--profile org-runtime)
  warn_unless_default_profile org-runtime
  require_org_runtime_image
  require_min_len NGERTIIN_ORG_RUNTIME_AUTH_KEY 32
  check_32byte_key DATABASE_CREDENTIAL_ENCRYPTION_KEY 1
  if [ -n "${NGERTIIN_ORG_RUNTIME_URL:-}" ]; then
    case "${NGERTIIN_ORG_RUNTIME_URL}" in
      http://* | https://*) ;;
      *) fail "NGERTIIN_ORG_RUNTIME_URL must be an http(s) URL (for example http://org-runtime.ngertiin.svc:8080)" ;;
    esac
  else
    warn "NGERTIIN_ORG_RUNTIME_URL is unset; /health/ready will not probe org-runtime readiness and single_org cannot auto-bind it"
  fi
fi

# Validate the Docker socket proxy profile (cloud computers) when enabled.
user_sandbox_enabled=0
if [ "${NGERTIIN_USER_SANDBOX_ENABLED:-0}" = "1" ] || [ "${CLOUD_COMPUTERS_PROFILE:-${USER_SANDBOX_PROFILE:-0}}" = "1" ]; then
  user_sandbox_enabled=1
  COMPOSE_ARGS+=(--profile cloud-computers)
  warn_unless_default_profile cloud-computers user-sandboxes
  if [ -z "${NGERTIIN_DOCKER_PROXY_URL:-}" ]; then
    fail "NGERTIIN_DOCKER_PROXY_URL must be set (for example http://docker-socket-proxy:2375) when the cloud-computers profile is enabled"
  else
    case "${NGERTIIN_DOCKER_PROXY_URL}" in
      http://* | https://*) ;;
      *) fail "NGERTIIN_DOCKER_PROXY_URL must use http(s) over the internal sandbox-control network" ;;
    esac
  fi
fi

# Cloud computers need the Docker socket proxy and a pinned image.
if [ -n "${NGERTIIN_CLOUD_COMPUTER_IMAGE:-}" ]; then
  require_digest_image NGERTIIN_CLOUD_COMPUTER_IMAGE
  [ "$user_sandbox_enabled" = "1" ] && [ -n "${NGERTIIN_DOCKER_PROXY_URL:-}" ] \
    || fail "NGERTIIN_CLOUD_COMPUTER_IMAGE needs the cloud-computers profile and NGERTIIN_DOCKER_PROXY_URL"
  case "${NGERTIIN_CLOUD_COMPUTER_NETWORK:-}" in
    data | *_data | host | sandbox-control | *_sandbox-control)
      fail "NGERTIIN_CLOUD_COMPUTER_NETWORK must never target data, host, or sandbox-control networks"
      ;;
  esac
fi

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  if ! docker compose --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" config -q >/dev/null 2>&1; then
    fail "docker compose config failed for ${COMPOSE_ARGS[*]}"
  fi
else
  warn "docker compose not found locally; skipped compose YAML validation"
fi

if [ "$errors" -gt 0 ]; then
  echo "Preflight failed with $errors error(s)." >&2
  exit 1
fi

if [ "$org_runtime_enabled" -eq 1 ]; then
  echo "PASS: production preflight checks succeeded (org-runtime enabled) for https://${NGERTIIN_APP_HOST} and https://${NGERTIIN_FILES_HOST}."
else
  echo "PASS: production preflight checks succeeded for https://${NGERTIIN_APP_HOST} and https://${NGERTIIN_FILES_HOST}."
fi
