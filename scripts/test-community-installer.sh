#!/usr/bin/env bash
# Exercise real release extraction, configuration, switching and backup scripts
# with local fixtures instead of contacting a registry, Docker or public DNS.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$#" = 0 ]; then
  "$0" standard
  "$0" personal
  exit 0
fi
options=()
if [ "$1" = personal ]; then options+=(--personal); fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export HOME="$work" PATH="$work/bin:$PATH"
mkdir "$work/bin" "$work/fixtures"
cat > "$work/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$*" in
  version*) echo 27.0.1 ;;
  "compose version"*) echo 2.32.0 ;;
  *" ls "*) echo "${EXISTING_PROJECT:-}" ;;
  *" ps -q "*) echo container-id ;;
  *" exec "*) printf database | gzip ;;
  "inspect "*Mounts*) echo storage ;;
  "inspect "*) echo running:healthy ;;
  "run "*)
    if [[ -n ${BROKEN_BACKUP:-} ]]; then echo corrupt; else tar czf - -T /dev/null; fi ;;
  "compose up "*) [[ -z ${BROKEN_START:-} ]] ;;
  *" config -q"|"compose pull"|"compose ps"|*" logs "*) ;;
  *) echo "Unexpected Docker invocation: $*" >&2; exit 1 ;;
esac
MOCK
cat > "$work/bin/curl" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$*" in
  *releases/download/*)
    while [[ $1 != -o ]]; do shift; done
    cp "$HOME/fixtures/$2" "$2" ;;
  *"http_code"*) printf 200 ;;
  *) echo '{"status":"ok","orgRuntime":{"status":"ready"},"cloudComputers":{"status":"ready"}}' ;;
esac
MOCK
chmod +x "$work/bin/"*
cat > "$work/settings" <<'ENV'
NGERTIIN_APP_HOST=app.example.org
NGERTIIN_FILES_HOST=files.example.org
NGERTIIN_EMAIL_FROM=from@example.org
ACME_EMAIL=admin@example.org
RESEND_API_KEY=re_fixture_only
ENV
chmod 600 "$work/settings"
installer=deploy/production/ngertiin-server
root="$HOME/.local/share/ngertiin-server"
manager="$root/ngertiin-server"
invoke() {
  python3 -c 'import platform,runpy,sys
platform.system = lambda: "Linux"
platform.machine = lambda: "x86_64"
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")' "$@"
}
reject() {
  if invoke "$@" >"$work/error" 2>&1; then echo "Unexpected success: $*" >&2; exit 1; fi
}
EXISTING_PROJECT=existing reject "$installer" install --local --settings "$work/settings"
grep -q 'Refusing to reuse' "$work/error"
invoke "$installer" install --local --settings "$work/settings" ${options[@]+"${options[@]}"}
check_profile() {
  local env="$root/current/.env"
  if [ "$1" = personal ]; then
    grep -qx 'NGERTIIN_PERSONAL_ONLY=1' "$env"
    grep -qx 'COMPOSE_PROFILES=cloud-computers' "$env"
    grep -qx 'NGERTIIN_ORG_RUNTIME_URL=' "$env"
    grep -qx 'NGERTIIN_ORG_RUNTIME_ENABLED=0' "$env"
  else
    grep -qx 'COMPOSE_PROFILES=org-runtime,cloud-computers' "$env"
    grep -qx 'NGERTIIN_ORG_RUNTIME_ENABLED=1' "$env"
  fi
}
check_profile "$1"
if [ "$1" = personal ]; then
  sed 's/^COMPOSE_PROFILES=.*/COMPOSE_PROFILES=org-runtime,cloud-computers/' "$root/current/.env" > "$work/conflict"
  chmod 600 "$work/conflict"
  if "$root/current/preflight.sh" "$work/conflict" > "$work/error" 2>&1; then exit 1; fi
  grep -q 'Personal installs require' "$work/error"
fi
reject "$installer" install --local --settings "$work/settings"
grep -q 'already exists' "$work/error"
invoke "$manager" status
invoke "$manager" doctor
invoke "$manager" logs
cp "$root/current/.env" "$work/original"
mkdir -p "$work/deploy"
cp -R "$root/current/." "$work/deploy/production"
rm "$work/deploy/production/.env"
sed -i.bak 's/^NGERTIIN_IMAGE_VERSION=.*/NGERTIIN_IMAGE_VERSION=v9.0.0-beta.1/;s/^NGERTIIN_WEB_IMAGE=.*/NGERTIIN_WEB_IMAGE=example.org\/web@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/' "$work/deploy/production/.env.example"
archive=ngertiin-compose.tar.gz
tar czf "$work/fixtures/$archive" -C "$work" deploy/production
echo invalid > "$work/fixtures/$archive.sha256"
reject "$manager" update --version v9.0.0-beta.1
grep -q 'checksum mismatch' "$work/error"
(cd "$work/fixtures" && sha256sum "$archive" > "$archive.sha256")
BROKEN_BACKUP=1 reject "$manager" update --version v9.0.0-beta.1
cmp "$work/original" "$root/current/.env"
test ! -e "$root/backups/LATEST_SUCCESS"
BROKEN_START=1 reject "$manager" update --version v9.0.0-beta.1
grep -q 'Startup or health check failed' "$work/error"
grep -q '^NGERTIIN_WEB_IMAGE=example.org/web@' "$root/current/.env"
(cd "$root/backups/latest" && sha256sum -c SHA256SUMS)
invoke "$manager" start
sed -i.bak 's/re_fixture_only/re_rotated/' "$root/current/.env"
sleep 1
invoke "$manager" rollback
check_profile "$1"
sed 's/re_fixture_only/re_rotated/' "$work/original" > "$work/expected"
cmp "$work/expected" "$root/current/.env"
test ! -e "$root/current/.previous/.env"
sleep 1
invoke "$manager" update --version v9.0.0-beta.1
grep -q '^NGERTIIN_IMAGE_VERSION=v9.0.0-beta.1$' "$root/current/.env"
grep -q '^RESEND_API_KEY=re_rotated$' "$root/current/.env"
reject "$manager" update --version v9.0.0-beta.1
grep -q 'already installed' "$work/error"
check_profile "$1"
echo "Community installer fixtures passed ($1)."
