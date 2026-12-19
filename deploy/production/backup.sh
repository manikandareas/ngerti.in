#!/usr/bin/env bash
# Operator backup for Ngertiin single-host production stack (P1.06).
# Backs up the MongoDB application database and RustFS object
# storage volume. Secrets (.env / encryption keys) MUST be backed up separately
# in an encrypted operator vault and are intentionally excluded from data snapshots.
set -euo pipefail

cd "$(dirname "$0")"

ENV_FILE="${ENV_FILE:-.env}"
[ -f "$ENV_FILE" ] || { echo "FAIL: $ENV_FILE not found" >&2; exit 1; }

# shellcheck source=./load-env.sh
. ./load-env.sh
load_dotenv_file "$ENV_FILE"

BACKUP_DIR="${BACKUP_DIR:-/var/backups/ngertiin}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
COMPOSE_ARGS=(-f docker-compose.yml)
if [ "${USE_TRAEFIK_OVERLAY:-0}" = "1" ]; then
  COMPOSE_ARGS+=(-f docker-compose.traefik.yml)
fi

umask 077
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
snap_dir="$(mktemp -d "${BACKUP_DIR}/.pending.XXXXXXXX")"
trap 'rm -rf "$snap_dir"' EXIT

compose() {
  docker compose --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" "$@"
}

echo "Starting Ngertiin backup into ${snap_dir}..."

# 1. Application database dump (excludes admin.system.users credentials).
compose exec -T -e "BACKUP_DB=${MONGODB_DB:-ngertiin}" mongo sh -ec '
  exec mongodump \
    --username="$MONGO_INITDB_ROOT_USERNAME" \
    --password="$MONGO_INITDB_ROOT_PASSWORD" \
    --authenticationDatabase=admin \
    --db="$BACKUP_DB" \
    --archive \
    --gzip
' > "${snap_dir}/mongo.archive.gz"

# 2. RustFS object storage volume snapshot.
rustfs_cid="$(compose ps -q rustfs)"
[ -n "$rustfs_cid" ] || { echo "FAIL: rustfs container is not running" >&2; exit 1; }
rustfs_vol="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$rustfs_cid")"
[ -n "$rustfs_vol" ] || { echo "FAIL: could not determine RustFS /data volume" >&2; exit 1; }

docker run --rm -v "${rustfs_vol}:/data:ro" alpine:3.21 \
  tar -czf - -C /data . > "${snap_dir}/rustfs-data.tar.gz"

gzip -t "${snap_dir}/mongo.archive.gz"
tar -tzf "${snap_dir}/rustfs-data.tar.gz" >/dev/null

# 3. Optional at-rest archive encryption when BACKUP_PASSPHRASE_FILE is configured.
encrypted="false"
if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then
  [ -f "$BACKUP_PASSPHRASE_FILE" ] || { echo "FAIL: BACKUP_PASSPHRASE_FILE not found" >&2; exit 1; }
  for artifact in mongo.archive.gz rustfs-data.tar.gz; do
    openssl enc -aes-256-cbc -pbkdf2 -salt \
      -pass "file:${BACKUP_PASSPHRASE_FILE}" \
      -in "${snap_dir}/${artifact}" \
      -out "${snap_dir}/${artifact}.enc"
    rm -f "${snap_dir}/${artifact}"
  done
  encrypted="true"
fi

# 4. Write checksums & metadata (no secrets, no private user content).
(
  cd "$snap_dir"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum ./* > SHA256SUMS
  else
    shasum -a 256 ./* > SHA256SUMS
  fi
)

cat > "${snap_dir}/manifest.json" <<EOF
{
  "timestamp": "${timestamp}",
  "appHost": "${NGERTIIN_APP_HOST:-}",
  "filesHost": "${NGERTIIN_FILES_HOST:-}",
  "backendImage": "${NGERTIIN_BACKEND_IMAGE:-}",
  "webImage": "${NGERTIIN_WEB_IMAGE:-}",
  "encrypted": ${encrypted},
  "excludesSecrets": true,
  "excludesUserComputers": true
}
EOF

final_dir="${BACKUP_DIR}/${timestamp}"
# A second backup in the same second must never overwrite a completed snapshot.
if [ -e "$final_dir" ]; then
  echo "FAIL: backup already exists for $timestamp" >&2
  exit 1
fi
mv "$snap_dir" "$final_dir"
trap - EXIT
snap_dir="$final_dir"
date -u +%s > "${BACKUP_DIR}/LATEST_SUCCESS"
ln -sfn "$snap_dir" "${BACKUP_DIR}/latest"

# 5. Enforce retention policy on old snapshot directories.
find "$BACKUP_DIR" -maxdepth 1 -mindepth 1 -type d -name '20*Z' -mtime "+${BACKUP_RETENTION_DAYS}" -exec rm -rf {} +

echo "PASS: backup written to ${snap_dir} (encrypted=${encrypted})."
echo "Reminder: keep ${ENV_FILE} (especially NGERTIIN_JWT_SECRET, OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY, DATABASE_CREDENTIAL_ENCRYPTION_KEY, and S3_SECRET_KEY) backed up separately in an encrypted operator vault."
