#!/usr/bin/env bash
# One dedicated, synthetic staging project. Never point this at a customer deployment.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
envfile=${CLOUD_ENV_FILE:-.env}
project=${CLOUD_PROJECT:-ngertiin-cloud-staging}
fail() { echo "$*" >&2; exit 1; }
[[ "$project" =~ ^ngertiin-cloud[0-9]*-[a-z0-9-]+$ ]] || fail 'Use a dedicated Cloud staging project'
check_private() {
  local shared
  [[ ! -L "$1" && -O "$1" ]] || fail 'Use an owned staging file or directory'
  shared="$(find "$1" -prune \( -perm -040 -o -perm -020 -o -perm -010 -o -perm -004 -o -perm -002 -o -perm -001 \) -print)"
  [[ -z "$shared" ]] || fail 'Keep staging credentials and backups owner-only'
}
[[ -f "$envfile" ]] || fail 'Run init.sh first'
check_private "$envfile"
unset COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_NAME
unset CLOUD_APP_HOST CLOUD_FILES_HOST CLOUD_PORT CLOUD_ENROLLMENT CLOUD_STOP CLOUD_MANAGED_AI CLOUD_PROVISIONING
unset CLOUD_PILOT_BUDGET
unset CLOUD_BACKEND_IMAGE CLOUD_WEB_IMAGE CLOUD_MONGO_ROOT CLOUD_MONGO_KEY CLOUD_REDIS_KEY CLOUD_NET
unset CLOUD_JWT_KEY CLOUD_RUNTIME_KEY CLOUD_DATABASE_KEY CLOUD_JOURNAL_KEY CLOUD_S3_KEY CLOUD_S3_USER
# Only this private file can select hosts, credentials and release images.
while IFS='=' read -r name value || [[ -n "$name" ]]; do
  [[ -z "$name" || "$name" = \#* ]] && continue
  [[ "$name" =~ ^CLOUD_(APP_HOST|FILES_HOST|PORT|ENROLLMENT|STOP|MANAGED_AI|PROVISIONING|PILOT_BUDGET|BACKEND_IMAGE|WEB_IMAGE|MONGO_ROOT|MONGO_KEY|REDIS_KEY|JWT_KEY|RUNTIME_KEY|DATABASE_KEY|JOURNAL_KEY|S3_KEY|S3_USER|NET)$ ]] || fail "Unknown staging setting $name"
  if [[ "$name" = CLOUD_PILOT_BUDGET ]]; then
    # A single flat JSON object. The backend validates fields, amounts and dates.
    budget_format='^\{[a-zA-Z0-9":,._ -]+\}$'
    [[ "$value" =~ $budget_format ]] || fail 'Invalid staging budget'
  else
    [[ "$value" =~ ^[a-zA-Z0-9_./:@-]+$ ]] || fail "Invalid staging setting $name"
  fi
  export "$name=$value"
done < "$envfile"

check_network() {
  [[ "$1" =~ ^10\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || fail 'Use a dedicated 10.x.y private network'
  (( 10#${BASH_REMATCH[1]} <= 255 && 10#${BASH_REMATCH[2]} <= 255 )) || fail 'Invalid staging network'
}
check_network "${CLOUD_NET:-10.237.91}"
[[ "$CLOUD_PORT" =~ ^[1-9][0-9]{3,4}$ ]] && (( CLOUD_PORT >= 1024 && CLOUD_PORT <= 65535 )) || fail 'Use an unprivileged staging port'
[[ "$CLOUD_S3_USER" =~ ^[a-f0-9]{20}$ ]] || fail 'Invalid staging upload identity'
keys=""
for name in CLOUD_MONGO_ROOT CLOUD_MONGO_KEY CLOUD_REDIS_KEY CLOUD_JWT_KEY CLOUD_RUNTIME_KEY CLOUD_DATABASE_KEY CLOUD_JOURNAL_KEY CLOUD_S3_KEY; do
  [[ "${!name}" =~ ^[a-f0-9]{64}$ ]] || fail "Invalid $name"
  keys="${keys:-}${!name} "
done
[[ "$(printf '%s' "$keys" | tr ' ' '\n' | sort -u | wc -l)" -eq 8 ]] || fail 'Use separate staging keys'
for host in "$CLOUD_APP_HOST" "$CLOUD_FILES_HOST"; do
  [[ "$host" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || fail 'Use a dedicated DNS hostname'
done
[[ "$CLOUD_APP_HOST" != "$CLOUD_FILES_HOST" ]] || fail 'Separate the app and upload origins'
for image in "$CLOUD_BACKEND_IMAGE" "$CLOUD_WEB_IMAGE"; do
  if [[ "$CLOUD_APP_HOST" == *.invalid && "$CLOUD_FILES_HOST" == *.invalid && "$image" =~ ^ngertiin-cloud1-(web|backend):local$ ]]; then continue; fi
  [[ "$image" =~ @sha256:[a-f0-9]{64}$ ]] || fail 'Pin both release images by digest'
done
for switch in "$CLOUD_STOP" "$CLOUD_ENROLLMENT" "$CLOUD_PROVISIONING" "$CLOUD_MANAGED_AI"; do
  [[ "$switch" =~ ^[01]$ ]] || fail 'Cloud flags must be 0 or 1'
done
files=(-f compose.yml)
if [[ "${CLOUD_OVERLAY:-0}" == 1 ]]; then
  files+=(-f compose.overlay.yml)
fi
compose() { docker compose -p "$project" --env-file "$envfile" "${files[@]}" "$@"; }
compose config --quiet
case "${1:-preflight}" in
  preflight)
    compose run --rm --no-deps -T --entrypoint caddy web validate --config /etc/caddy/Caddyfile
    compose run --rm --no-deps -T backend bun -e '
      import {config} from "./src/config"
      import {assertProductionConfig} from "./src/lib/production-config-guard"
      import {assertCloudConfig} from "./src/lib/instance/cloud"
      assertProductionConfig(config)
      assertCloudConfig(config)'
    ;;
  up) compose up -d --wait --wait-timeout 210 ;;
  check)
    probe() {
      local result
      result="$(curl --max-time 10 -sS -o /dev/null -w '%{http_code}' -X "${4:-GET}" -H "Host: $1" -H 'Accept: application/json' "http://127.0.0.1:$CLOUD_PORT$2")"
      [[ "$result" == "$3" ]] || fail "$2 returned $result, expected $3"
    }
    probe "$CLOUD_APP_HOST" /health/ready 200
    probe "$CLOUD_APP_HOST" / 200
    probe "$CLOUD_APP_HOST" /admin/session 404
    probe "$CLOUD_APP_HOST" /internal/.well-known/jwks.json 404
    skills=/internal/claude-code-runtime-skills/0123456789abcdef01234567
    probe "$CLOUD_APP_HOST" "$skills" 401
    probe "$CLOUD_APP_HOST" "$skills" 404 POST
    probe "$CLOUD_FILES_HOST" "$skills" 404
    managed=/internal/llm-proxy/managed/custom-openai/chat/completions
    probe "$CLOUD_APP_HOST" "$managed" 404
    probe "$CLOUD_APP_HOST" "$managed" 401 POST
    probe "$CLOUD_APP_HOST" /internal/llm-proxy/custom-openai/chat/completions 404 POST
    probe "$CLOUD_FILES_HOST" "$managed" 404 POST
    probe "$CLOUD_APP_HOST" /teams/0123456789abcdef01234567/box-billing/page 404
    probe "$CLOUD_APP_HOST" /teams/0123456789abcdef01234567/cloud/summary 401
    probe "$CLOUD_APP_HOST" /_workspace/cloud-download 401
    probe "$CLOUD_FILES_HOST" /cloud-journal/test 404
    probe unknown.invalid /health/ready 404
    echo 'Staging health and routing checks passed'
    ;;
  fixture) compose exec -T backend bun scripts/cloud-staging.ts seed ;;
  inventory|manual) compose exec -T backend bun scripts/cloud-staging.ts "$1" ;;
  backup)
    dest="${2:?provide an unused private snapshot directory}"
    [[ "$dest" == /* ]] || fail 'Choose an absolute private snapshot path'
    mkdir -m 700 "$dest"
    # No clients, workers or object writes during this offline snapshot.
    compose stop web backend rustfs
    compose exec -T mongo sh -ec '
      exec mongodump --quiet --username="$MONGO_INITDB_ROOT_USERNAME" --password="$MONGO_INITDB_ROOT_PASSWORD" \
        --authenticationDatabase=admin --db=ngertiin_cloud_staging --archive --gzip' > "$dest/db.gz"
    compose run --no-deps --rm -T --entrypoint tar rustfs -czf - -C /data . > "$dest/objects.tar.gz"
    (cd "$dest"; gzip -t db.gz; tar -tzf objects.tar.gz >/dev/null; shasum -a 256 db.gz objects.tar.gz > SHA256SUMS)
    echo 'Offline staging snapshot complete. Service remains stopped until stage.sh up.'
    ;;
  restore-check)
    dest="${2:?provide a staging snapshot directory}"
    [[ "$dest" == /* && -d "$dest" ]] || fail 'Choose an absolute staging snapshot directory'
    check_private "$dest"
    for file in db.gz objects.tar.gz SHA256SUMS; do
      [[ -f "$dest/$file" ]] || fail 'Missing staging snapshot file'
      check_private "$dest/$file"
    done
    (cd "$dest"; shasum -a 256 -c SHA256SUMS; tar -tzf objects.tar.gz >/dev/null)
    # No web service, scheduler, exposed ports, hosted credentials or replay.
    project="ngertiin-cloud-restore-$(openssl rand -hex 8)"
    check_network "${CLOUD_RESTORE_NET:-10.237.92}"
    [[ "${CLOUD_RESTORE_NET:-10.237.92}" != "${CLOUD_NET:-10.237.91}" ]] || fail 'Keep restore and staging networks separate'
    export CLOUD_NET="${CLOUD_RESTORE_NET:-10.237.92}"
    CLOUD_JWT_KEY="$(openssl rand -hex 32)"
    CLOUD_MONGO_ROOT="$(openssl rand -hex 32)"
    CLOUD_MONGO_KEY="$(openssl rand -hex 32)"
    CLOUD_RUNTIME_KEY="$(openssl rand -hex 32)"
    export CLOUD_STOP=1 CLOUD_ENROLLMENT=0 CLOUD_MANAGED_AI=0 CLOUD_PROVISIONING=0
    cleanup_restore() {
      compose down --volumes --remove-orphans
      # Swarm can release the last endpoint after Compose has returned.
      if [[ "${CLOUD_OVERLAY:-0}" == 1 ]]; then
        sleep 4
        compose down --volumes --remove-orphans
      fi
    }
    trap cleanup_restore EXIT
    compose up -d --wait mongo
    compose run --no-deps --rm -T initialize
    compose exec -T mongo sh -ec '
      exec mongorestore --quiet --stopOnError --username="$MONGO_INITDB_ROOT_USERNAME" --password="$MONGO_INITDB_ROOT_PASSWORD" \
        --authenticationDatabase=admin --archive --gzip --nsInclude="ngertiin_cloud_staging.cloud_*" \
        --nsInclude="ngertiin_cloud_staging.operator_audit" --nsInclude="ngertiin_cloud_staging.operator_stop_log" \
        --nsInclude="ngertiin_cloud_staging.operator_receipts" --nsInclude="ngertiin_cloud_staging.operator_rotation_requests" \
        --nsInclude="ngertiin_cloud_staging.users" --nsInclude="ngertiin_cloud_staging.teams" \
        --nsInclude="ngertiin_cloud_staging.file_transfer_*" --nsExclude="*.cloud_downloads" \
        --nsExclude="*.cloud_private_exports" --nsExclude="*.cloud_routine_notices"' < "$dest/db.gz"
    compose run --no-deps --rm -T --entrypoint tar rustfs -xzf - -C /data < "$dest/objects.tar.gz"
    compose up -d --wait rustfs
    compose run --rm --no-deps -T backend bun scripts/cloud-staging.ts verify
    ;;
  *) fail 'Expected preflight, up, check, fixture, inventory, manual, backup or restore-check' ;;
esac
