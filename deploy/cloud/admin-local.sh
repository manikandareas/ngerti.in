#!/usr/bin/env bash
# One temporary, offline supplier fixture. No developer .env or existing DB.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
port="${1:-3010}"
[[ "$port" =~ ^[1-9][0-9]{3,4}$ ]] && (( port>=1024 && port<=65535 )) || { echo "Use a loopback port in 1024..65535" >&2; exit 1; }
(cd apps/admin && bun install --frozen-lockfile --ignore-scripts && bun run build)
work="$(mktemp -d "${TMPDIR:-/tmp}/ngertiin-admin.XXXXXXXX")"
db_id=''
admin_pid=''
cleanup() {
  if [[ -n "$admin_pid" ]]; then
    kill "$admin_pid" 2>/dev/null || true
    wait "$admin_pid" 2>/dev/null || true
  fi
  if [[ -n "$db_id" ]]; then docker rm -f -v "$db_id" >/dev/null || true; fi
  rm -f "$work/password" "$work/factors.json" "$work/session.env" "$work/listener.log"
  rmdir "$work"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
nonce="$(openssl rand -hex 8)"
db_id="$(docker run --rm -d --name "ngertiin-admin-test-$nonce" \
  -e GLIBC_TUNABLES=glibc.pthread.rseq=1 -p 127.0.0.1::27017 mongo:8.0.32 --replSet rs0 --bind_ip_all)"
wait_for_mongo() {
  for _ in {1..60}; do
    if docker exec "$db_id" mongosh --quiet --eval "$1" >/dev/null 2>&1; then return; fi
    sleep 1
  done
  echo "Local MongoDB startup timed out" >&2
  return 1
}
wait_for_mongo 'quit(db.adminCommand({ping:1}).ok ? 0 : 1)'
docker exec "$db_id" mongosh --quiet --eval \
  'quit(rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]}).ok ? 0 : 1)'
wait_for_mongo 'quit(db.hello().isWritablePrimary ? 0 : 1)'
mongo="$(docker port "$db_id" 27017/tcp)"
[[ "$mongo" == 127.0.0.1:* ]]
origin="http://127.0.0.1:$port"
cat > "$work/session.env" <<ENV
MONGODB_URI=mongodb://$mongo/?replicaSet=rs0&directConnection=true
MONGODB_DB=ngertiin_cloud_test_$nonce
NGERTIIN_INSTANCE_MODE=multi_tenant
NGERTIIN_CLOUD_ENABLED=1
NGERTIIN_CLOUD_ENROLLMENT=1
NGERTIIN_CLOUD_MANAGED_AI=1
NGERTIIN_CLOUD_PROVISIONING=1
NGERTIIN_CLOUD_FIXTURES=1
NGERTIIN_CLOUD_OWNER_ID=$(openssl rand -hex 12)
NGERTIIN_CLOUD_OWNER_MFA_KEY=$(openssl rand -hex 32)
NGERTIIN_CLOUD_ADMIN_ORIGIN=$origin
ENV
cd apps/server
runtime=(env -i HOME="$HOME" PATH="$PATH" bun --env-file="$work/session.env")
"${runtime[@]}" scripts/cloud-admin-fixture.ts
openssl rand -hex 18 > "$work/password"
"${runtime[@]}" scripts/cloud-admin.ts setup < "$work/password" > "$work/factors.json"
"${runtime[@]}" scripts/cloud-admin.ts serve 2>"$work/listener.log" &
admin_pid=$!
# Wait for this process to bind. Another service might already own the port.
for _ in {1..30}; do
  if grep -q "^Ngertiin Admin listening on loopback port $port$" "$work/listener.log" 2>/dev/null; then break; fi
  kill -0 "$admin_pid" 2>/dev/null || break
  sleep 1
done
if ! kill -0 "$admin_pid" 2>/dev/null || ! grep -q "^Ngertiin Admin listening on loopback port $port$" "$work/listener.log"; then
  echo "Could not start Ngertiin Admin. Check the fixture and choose a free loopback port." >&2
  exit 1
fi
echo "Local Admin at $origin"
echo "Temporary owner password in $work/password"
echo "Private authenticator setup key and offline codes in $work/factors.json"
echo "Press Ctrl-C to delete this drill and its credentials."
wait "$admin_pid"
