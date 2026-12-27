#!/usr/bin/env bash
set -euo pipefail
cd "$HOME/ngertiin"
umask 077
exec 9>.deploy.lock
flock -w 300 9
test -s private/backup.key
test "$(docker compose ps --status running -q | wc -l)" -eq 6
image=$(docker compose config --images | grep '^mongo:')
name="cloud-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.gpg"
tmp=$(mktemp -d backups/.snapshot-XXXXXXXX)
paused=0
cleanup() {
  if ((paused)); then docker compose unpause; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
# A bounded, crash-consistent snapshot. Compression runs after writes resume.
paused=1
docker compose pause web admin server
docker compose pause mongo redis rustfs
timeout 45 docker run --rm --network none --read-only --entrypoint tar \
  -v "$PWD:/snapshot:ro" "$image" -C /snapshot --numeric-owner --exclude=private/backup.key \
  -cf - data private .env Caddyfile compose.yml scripts > "$tmp/snapshot.tar"
docker compose unpause
paused=0
gzip -1c "$tmp/snapshot.tar" | gpg --quiet --batch --pinentry-mode loopback \
  --passphrase-file private/backup.key --cipher-algo AES256 --compress-algo none \
  --symmetric --output "$tmp/$name"
gpg --quiet --batch --pinentry-mode loopback --passphrase-file private/backup.key \
  --decrypt "$tmp/$name" | tar -tzf - >/dev/null
(cd "$tmp" && sha256sum "$name" > "$name.sha256")
mv "$tmp/$name" "$tmp/$name.sha256" backups/
echo "Verified backups/$name"
