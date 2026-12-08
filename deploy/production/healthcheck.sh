#!/usr/bin/env bash
# Operator health & backup-age probe (P1.08).
# Inspects public HTTPS health endpoints, container status, disk pressure, and
# latest backup age without accessing any private conversation content.
set -euo pipefail

cd "$(dirname "$0")"

ENV_FILE="${ENV_FILE:-.env}"
REQUIRE_BACKUP=0
for arg in "$@"; do
  case "$arg" in
    --require-backup) REQUIRE_BACKUP=1 ;;
  esac
done

[ -f "$ENV_FILE" ] || { echo "FAIL: $ENV_FILE not found" >&2; exit 1; }

# shellcheck source=./load-env.sh
. ./load-env.sh
load_dotenv_file "$ENV_FILE"

BACKUP_DIR="${BACKUP_DIR:-/var/backups/ngertiin}"
BACKUP_MAX_AGE_HOURS="${BACKUP_MAX_AGE_HOURS:-26}"
COMPOSE_ARGS=(-f docker-compose.yml)
if [ "${USE_TRAEFIK_OVERLAY:-0}" = "1" ]; then
  COMPOSE_ARGS+=(-f docker-compose.traefik.yml)
fi

failures=()
record_fail() {
  failures+=("$1")
  echo "FAIL: $1" >&2
}

check_http_json_ok() {
  local label="$1"
  local url="$2"
  local body
  if ! body="$(curl -fsS --max-time 10 "$url" 2>/dev/null)"; then
    record_fail "${label} unreachable (${url})"
    return
  fi
  if ! printf '%s' "$body" | grep -q '"status":"ok"'; then
    record_fail "${label} unhealthy (${body})"
  fi
}

check_http_200() {
  local label="$1"
  local url="$2"
  local code
  code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$url" || echo 000)"
  if [ "$code" != "200" ]; then
    record_fail "${label} returned HTTP ${code} (${url})"
  fi
}

check_http_200 "web index" "https://${NGERTIIN_APP_HOST}/"
check_http_json_ok "backend readiness" "https://${NGERTIIN_APP_HOST}/health/ready"
check_http_json_ok "redis health" "https://${NGERTIIN_APP_HOST}/health/redis"
check_http_200 "rustfs health" "https://${NGERTIIN_FILES_HOST}/health"

services=(mongo redis rustfs backend web)
if [ "${NGERTIIN_ORG_RUNTIME_ENABLED:-0}" = "1" ] || [ "${ORG_RUNTIME_PROFILE:-0}" = "1" ]; then
  COMPOSE_ARGS+=(--profile org-runtime)
  services+=(org-runtime)
fi
if [ "${NGERTIIN_USER_SANDBOX_ENABLED:-0}" = "1" ] || [ "${USER_SANDBOX_PROFILE:-0}" = "1" ]; then
  COMPOSE_ARGS+=(--profile user-sandboxes)
  services+=(docker-socket-proxy)
fi

for svc in "${services[@]}"; do
  cid="$(docker compose --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" ps -q "$svc" 2>/dev/null || true)"
  if [ -z "$cid" ]; then
    record_fail "container ${svc} is missing"
    continue
  fi
  state="$(docker inspect --format '{{.State.Status}}:{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || echo 'unknown')"
  if [ "$state" != "running:healthy" ]; then
    record_fail "container ${svc} state is ${state}"
  fi
done

ready_body="$(curl -fsS --max-time 10 "https://${NGERTIIN_APP_HOST}/health/ready" 2>/dev/null || true)"
if [ -n "${NGERTIIN_ORG_RUNTIME_URL:-}" ] && ! printf '%s' "$ready_body" | grep -q '"orgRuntime":{"status":"ready"'; then
  record_fail "org-runtime not reported ready by /health/ready (${ready_body})"
fi
if [ -n "${NGERTIIN_DOCKER_PROXY_URL:-}" ] && [ -n "${NGERTIIN_USER_SANDBOX_IMAGE:-}" ] &&
  ! printf '%s' "$ready_body" | grep -q '"userSandbox":{"status":"ready"'; then
  record_fail "user sandboxes not reported ready by /health/ready (${ready_body})"
fi

disk_pct="$(df -P / | awk 'NR==2 { gsub("%", "", $5); print $5 }')"
if [ -n "$disk_pct" ] && [ "$disk_pct" -ge 90 ]; then
  record_fail "root disk usage is ${disk_pct}% (>= 90%)"
fi

# Count-only check for recent stuck turns or unhandled backend rejections (no chat content inspected).
recent_logs="$(docker compose --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" logs --since 15m --no-color backend 2>/dev/null || true)"
stuck_count="$(printf '%s\n' "$recent_logs" | grep -c '"event":"agent\.stuck_turn\.detected"' || true)"
unhandled_count="$(printf '%s\n' "$recent_logs" | grep -c '"event":"backend\.unhandled_rejection"' || true)"
if [ "${stuck_count:-0}" -gt 0 ]; then
  echo "WARN: ${stuck_count} stuck turn(s) detected in last 15m" >&2
fi
if [ "${unhandled_count:-0}" -gt 0 ]; then
  echo "WARN: ${unhandled_count} unhandled backend rejection(s) in last 15m" >&2
fi

if [ -f "${BACKUP_DIR}/LATEST_SUCCESS" ]; then
  last_ts="$(cat "${BACKUP_DIR}/LATEST_SUCCESS")"
  now_ts="$(date -u +%s)"
  age_hours=$(( (now_ts - last_ts) / 3600 ))
  if [ "$age_hours" -gt "$BACKUP_MAX_AGE_HOURS" ]; then
    record_fail "latest backup is ${age_hours}h old (limit ${BACKUP_MAX_AGE_HOURS}h)"
  fi
elif [ "$REQUIRE_BACKUP" -eq 1 ]; then
  record_fail "no recorded successful backup in ${BACKUP_DIR}/LATEST_SUCCESS"
else
  echo "WARN: no backup recorded yet in ${BACKUP_DIR}/LATEST_SUCCESS" >&2
fi

if [ "${#failures[@]}" -gt 0 ]; then
  summary="$(printf '; %s' "${failures[@]}")"
  summary="${summary#; }"
  if [ -n "${ALERT_WEBHOOK_URL:-}" ]; then
    payload="$(printf '{"content":"[Ngertiin ALERT] %s: %s","text":"[Ngertiin ALERT] %s: %s"}' \
      "${NGERTIIN_APP_HOST}" "${summary//\"/\\\"}" "${NGERTIIN_APP_HOST}" "${summary//\"/\\\"}")"
    curl -fsS --max-time 10 -H 'Content-Type: application/json' -d "$payload" "$ALERT_WEBHOOK_URL" >/dev/null 2>&1 || true
  fi
  exit 1
fi

echo "PASS: https://${NGERTIIN_APP_HOST} and https://${NGERTIIN_FILES_HOST} are healthy (disk ${disk_pct}%)."
