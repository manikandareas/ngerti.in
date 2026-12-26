#!/usr/bin/env bash
# Pull an encrypted online copy to the operator's off-host machine. A live
# DB dump and a file copy are not an atomic snapshot. Keep offline drills too.
set -euo pipefail
umask 077
: "${CLOUD_BACKUP_HOST:?set the pilot SSH alias}"
: "${CLOUD_BACKUP_KEY:?set the protected passphrase file}"
: "${CLOUD_BACKUP_DIR:?set the off-host backup directory}"
[[ "$CLOUD_BACKUP_HOST" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]
[[ "$CLOUD_BACKUP_DIR" = /* && "$CLOUD_BACKUP_KEY" = /* ]]
[[ -s "$CLOUD_BACKUP_KEY" && -O "$CLOUD_BACKUP_KEY" && ! -L "$CLOUD_BACKUP_KEY" ]]
mkdir -p "$CLOUD_BACKUP_DIR"
[[ -O "$CLOUD_BACKUP_DIR" && ! -L "$CLOUD_BACKUP_DIR" ]]
for path in "$CLOUD_BACKUP_KEY" "$CLOUD_BACKUP_DIR"; do
  [[ -z "$(find "$path" -prune \( -perm -040 -o -perm -020 -o -perm -010 -o -perm -004 -o -perm -002 -o -perm -001 \) -print)" ]]
done
cd "$CLOUD_BACKUP_DIR"
dest="$(date -u +%Y%m%dT%H%M%SZ)"
[[ ! -e "$dest" ]]
tmp="$(mktemp -d .pending.XXXXXXXX)"
trap 'rm -rf -- "$tmp"' EXIT
remote() {
  ssh -T -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=20 -o ServerAliveCountMax=3 "$CLOUD_BACKUP_HOST" "$@"
}
cipher() {
  openssl enc -aes-256-cbc -salt -pbkdf2 -iter 600000 -pass "file:$CLOUD_BACKUP_KEY" "$@"
}
remote 'docker exec ngertiin-cloud-pilot-mongo-1 sh -ec '\''exec mongodump --quiet --authenticationDatabase=admin --username="$MONGO_INITDB_ROOT_USERNAME" --password="$MONGO_INITDB_ROOT_PASSWORD" --db=ngertiin_cloud_pilot --archive --gzip'\''' |
  cipher > "$tmp/db.gz.enc"
remote 'docker exec ngertiin-cloud-pilot-rustfs-1 tar -czf - -C /data .' |
  cipher > "$tmp/objects.tar.gz.enc"
cipher -d -in "$tmp/db.gz.enc" | gzip -t
cipher -d -in "$tmp/objects.tar.gz.enc" | tar -tzf - > /dev/null
(cd "$tmp"; shasum -a 256 db.gz.enc objects.tar.gz.enc > SHA256SUMS)
mv "$tmp" "$dest"
trap - EXIT
echo "Verified encrypted pilot backup $dest"
