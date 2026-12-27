#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$HOME/ngertiin"
exec 9>.deploy.lock
flock -w 300 9
current=$(sed -n 's/^RELEASE=//p' .env)
[[ $current =~ ^[a-f0-9]{40}$ ]]
if [[ ${1:-} == rollback ]]; then
  rev=$(sed -n 's/^RELEASE=//p' releases/previous.env)
  [[ $rev =~ ^[a-f0-9]{40}$ && $rev != "$current" ]]
else
  [[ $# == 4 && $1 =~ ^[a-f0-9]{40}$ ]]
  rev=$1
  if [[ $rev == "$current" ]]; then scripts/health.sh; exit 0; fi
  # Fetch only deployment configuration from the authenticated main revision.
  repo=https://github.com/manikandareas/ngerti.in.git
  stage=$(mktemp -d releases/.stage-XXXXXXXX)
  trap 'rm -rf -- "$stage"' EXIT
  git init -q --bare "$stage/source"
  git --git-dir="$stage/source" remote add origin "$repo"
  git --git-dir="$stage/source" fetch -q --filter=blob:none --depth=1 --no-tags origin refs/heads/main
  [[ $(git --git-dir="$stage/source" rev-parse FETCH_HEAD) == "$rev" ]] || { echo 'Superseded by main'; exit 1; }
  git --git-dir="$stage/source" archive "$rev" deploy/vps/{compose.yml,Caddyfile,scripts} | tar -x -C "$stage"
  cfg=$stage/deploy/vps
  printf 'RELEASE=%s\nSERVER_IMAGE=%s\nWEB_IMAGE=%s\nADMIN_IMAGE=%s\nCADDY_REV=%s\nNGN_PUBLIC=true\n' \
    "$rev" "$2" "$3" "$4" "$(sha256sum "$cfg/Caddyfile" | cut -d' ' -f1)" > "$cfg/images.env"
  docker compose --project-directory "$PWD" --env-file "$cfg/images.env" -f "$cfg/compose.yml" config -q
  docker run --rm --network none --entrypoint caddy -v "$PWD/$cfg/Caddyfile:/etc/caddy/Caddyfile:ro" \
    -e CLOUD_APP_HOST=app.ngerti.in -e CLOUD_FILES_HOST=files.ngerti.in "$3" validate --config /etc/caddy/Caddyfile
  if [[ -d releases/$rev ]]; then
    diff -qr "$cfg" "releases/$rev"
  else
    mv "$cfg" "releases/$rev"
  fi
fi
test -s "releases/$rev/images.env"
# Hold the active images through the host's daily unused-image prune.
for role in server web admin; do
  id=$(docker compose images -q "$role" | head -1)
  test -n "$id"
  name=ngertiin-rollback-$role
  if docker container inspect "$name" >/dev/null 2>&1; then docker rm -v "$name" >/dev/null; fi
  docker create --network none --name "$name" --entrypoint /bin/true "$id" >/dev/null
done
activate() {
  local src="releases/$1" file
  for file in compose.yml Caddyfile; do
    if ! cmp -s "$src/$file" "$file"; then
      install -m 644 "$src/$file" "$file.next" || return 1
      mv "$file.next" "$file" || return 1
    fi
  done
  install -m 600 "$src/images.env" .env.next || return 1
  mv .env.next .env || return 1
  docker compose up -d --no-deps --pull never --wait --wait-timeout 120 server admin web || return 1
  "$src/scripts/health.sh" || return 1
  if [[ -e releases/live ]]; then
    curl --retry 5 --retry-all-errors --max-time 10 -fsS https://app.ngerti.in/health/ready -o /dev/null || return 1
  fi
  install -m 700 "$src"/scripts/*.sh scripts/ || return 1
}
if activate "$rev"; then
  cp "releases/$current/images.env" releases/previous.env
  cp .env releases/current.env
  echo "Healthy release $rev"
else
  echo "Activation failed. Restoring $current" >&2
  activate "$current" || { echo 'Rollback failed. Operator intervention required.' >&2; exit 2; }
  exit 1
fi
