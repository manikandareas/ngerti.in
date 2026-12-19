#!/usr/bin/env bash
# Isolated backup restore verification drill (P1.06).
# Restores a backup snapshot into a completely separate temporary Compose project
# (distinct volumes and loopback port) without touching the live deployment.
set -euo pipefail

cd "$(dirname "$0")"

ENV_FILE="${ENV_FILE:-.env}"
KEEP_STACK=0
SNAP_DIR=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --keep) KEEP_STACK=1; shift ;;
    --env-file) ENV_FILE="$2"; shift 2 ;;
    *) SNAP_DIR="$1"; shift ;;
  esac
done

[ -f "$ENV_FILE" ] || { echo "FAIL: $ENV_FILE not found" >&2; exit 1; }

# shellcheck source=./load-env.sh
. ./load-env.sh
load_dotenv_file "$ENV_FILE"

BACKUP_DIR="${BACKUP_DIR:-/var/backups/ngertiin}"
if [ -z "$SNAP_DIR" ]; then
  SNAP_DIR="${BACKUP_DIR}/latest"
fi
SNAP_DIR="$(cd "$SNAP_DIR" && pwd)"
[ -f "${SNAP_DIR}/SHA256SUMS" ] || { echo "FAIL: SHA256SUMS missing in ${SNAP_DIR}" >&2; exit 1; }

echo "Verifying checksums in ${SNAP_DIR}..."
(
  cd "$SNAP_DIR"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c SHA256SUMS
  else
    shasum -a 256 -c SHA256SUMS
  fi
)

WORK_DIR="$(mktemp -d /tmp/ngertiin-restore-verify.XXXXXX)"
PROJECT_NAME="ngertiin-restore-$(openssl rand -hex 8)"
# Never let the production project or its proxy overlay participate in a drill.
unset COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES
umask 077
grep -v '^COMPOSE_' "$ENV_FILE" > "$WORK_DIR/drill.env"
ENV_FILE="$WORK_DIR/drill.env"
RESTORE_PORT="${RESTORE_VERIFY_PORT:-18089}"

cleanup() {
  if [ "$KEEP_STACK" -eq 0 ]; then
    # A missing override file can make Compose fall back to the live project.
    # Delete only Docker objects belonging to this unique drill.
    local filter="label=com.docker.compose.project=$PROJECT_NAME"
    docker ps -aq --filter "$filter" | xargs -r docker rm -f >/dev/null
    docker volume ls -q --filter "$filter" | xargs -r docker volume rm >/dev/null
    docker network ls -q --filter "$filter" | xargs -r docker network rm >/dev/null
  fi
  rm -rf "$WORK_DIR"
}

OVERRIDE_FILE="${WORK_DIR}/override.yml"
trap cleanup EXIT

PROD_DIR="$(pwd)"
cat > "$OVERRIDE_FILE" <<EOF
networks:
  probe: {}
  edge:
    internal: true
services:
  backend:
    environment:
      NGERTIIN_ORG_RUNTIME_URL: ""
      NGERTIIN_DOCKER_PROXY_URL: ""
      NGERTIIN_CLOUD_COMPUTER_IMAGE: ""
  web:
    networks: [edge, probe]
    ports: !override
      - 127.0.0.1:${RESTORE_PORT}:3000
    volumes: !override
      - ${PROD_DIR}/Caddyfile.proxy:/etc/caddy/Caddyfile:ro
    healthcheck:
      test: ['CMD', 'wget', '-qO-', 'http://127.0.0.1:3000/health/ready']
      interval: 5s
      timeout: 5s
      retries: 20
EOF

MONGO_ARCHIVE="${SNAP_DIR}/mongo.archive.gz"
RUSTFS_ARCHIVE="${SNAP_DIR}/rustfs-data.tar.gz"
if [ -f "${MONGO_ARCHIVE}.enc" ]; then
  [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] && [ -f "$BACKUP_PASSPHRASE_FILE" ] || {
    echo "FAIL: encrypted backup requires BACKUP_PASSPHRASE_FILE" >&2
    exit 1
  }
  openssl enc -d -aes-256-cbc -pbkdf2 \
    -pass "file:${BACKUP_PASSPHRASE_FILE}" \
    -in "${MONGO_ARCHIVE}.enc" -out "${WORK_DIR}/mongo.archive.gz"
  openssl enc -d -aes-256-cbc -pbkdf2 \
    -pass "file:${BACKUP_PASSPHRASE_FILE}" \
    -in "${RUSTFS_ARCHIVE}.enc" -out "${WORK_DIR}/rustfs-data.tar.gz"
  MONGO_ARCHIVE="${WORK_DIR}/mongo.archive.gz"
  RUSTFS_ARCHIVE="${WORK_DIR}/rustfs-data.tar.gz"
fi

rc() {
  docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
    -f docker-compose.yml -f "$OVERRIDE_FILE" "$@"
}

start_epoch="$(date +%s)"
echo "Starting isolated restore environment (${PROJECT_NAME})..."
[ "$(rc config --format json | python3 -c 'import json,sys;print(json.load(sys.stdin)["name"])')" = "$PROJECT_NAME" ] || exit 1
rc up -d --wait mongo redis

echo "Restoring MongoDB archive..."
rc exec -T -e "RESTORE_DB=${MONGODB_DB:-ngertiin}" mongo sh -ec '
  exec mongorestore \
    --username="$MONGO_INITDB_ROOT_USERNAME" \
    --password="$MONGO_INITDB_ROOT_PASSWORD" \
    --authenticationDatabase=admin \
    --nsInclude="${RESTORE_DB}.*" \
    --drop \
    --archive \
    --gzip
' < "$MONGO_ARCHIVE"

echo "Restoring RustFS data volume..."
rc create rustfs >/dev/null
rustfs_cid="$(rc ps -aq rustfs)"
rustfs_vol="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$rustfs_cid")"
[ "$rustfs_vol" = "${PROJECT_NAME}_rustfs-data" ] || { echo "FAIL: could not locate isolated RustFS volume" >&2; exit 1; }
docker run --rm -i -v "${rustfs_vol}:/data" alpine:3.21 \
  tar -xzf - -C /data < "$RUSTFS_ARCHIVE"

echo "Starting isolated RustFS, backend, and web..."
rc up -d --wait rustfs backend web

echo "Verifying restored stack health and record counts..."
curl -fsS "http://127.0.0.1:${RESTORE_PORT}/health/ready" | grep -q '"ok"'
curl -fsS "http://127.0.0.1:${RESTORE_PORT}/health/redis" | grep -q '"ok"'

rc exec -T mongo mongosh "mongodb://127.0.0.1:27017/${MONGODB_DB:-ngertiin}?directConnection=true" --quiet --eval '
  db.getSiblingDB("admin").auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD);
  const cols = db.getCollectionNames().sort();
  const counts = {};
  for (const name of cols) counts[name] = db.getCollection(name).countDocuments();
  print(JSON.stringify({ collectionCount: cols.length, counts }, null, 2));
'

elapsed=$(( $(date +%s) - start_epoch ))
echo "PASS: isolated restore verification succeeded in ${elapsed}s (endpoint http://127.0.0.1:${RESTORE_PORT})."
if [ "$KEEP_STACK" -eq 1 ]; then
  echo "Stack left running (--keep). Tear down manually with: docker compose -p ${PROJECT_NAME} down -v"
fi
