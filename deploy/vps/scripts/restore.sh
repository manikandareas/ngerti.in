#!/usr/bin/env bash
# Restore into a new directory. Never overwrite the running instance.
set -euo pipefail
umask 077
[[ $# == 2 && $2 == /* && ! -e $2 ]] || { echo 'Usage: restore.sh BACKUP /new/absolute/directory' >&2; exit 64; }
archive=$(realpath -e "$1")
dest=$2
cd "$HOME/ngertiin"
digest=$(cut -d ' ' -f1 "$archive.sha256")
[[ $digest =~ ^[0-9a-f]{64}$ && $(sha256sum "$archive" | cut -d ' ' -f1) == "$digest" ]]
image=$(docker compose config --images | grep '^mongo:')
mkdir -m 700 "$dest"
gpg --quiet --batch --pinentry-mode loopback --passphrase-file private/backup.key --decrypt "$archive" |
  docker run -i --rm --network none --read-only --entrypoint tar -v "$dest:/restore" "$image" \
    -C /restore --numeric-owner -xzf -
test -s "$dest/compose.yml" && test -s "$dest/.env" || exit 1
echo "Recovered $dest. No services started."
