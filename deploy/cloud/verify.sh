#!/usr/bin/env bash
# Disposable integration checks. Never reuse the staging or developer databases.
set -euo pipefail
umask 077
bucket=cloud-test
bundle=''
pilot_home=''
edge=''
pilot_name=''
if (( $# )); then
  if [[ "$#" != 2 || "$1" != --computer || ! -s "$2/runtime-version" || ! -x "$2/bin/ngertiin" ]]; then
    echo 'Usage: bash deploy/cloud/verify.sh [--computer /absolute/path/to/staged-bundle]' >&2
    exit 2
  fi
  bucket=cloud-transfers
  bundle="$(cd "$2" && pwd -P)"
fi
cd "$(dirname "$0")/../.."
bun --no-env-file deploy/cloud/inventory.ts >/dev/null
nonce="$(openssl rand -hex 8)"
db_id=''
object_id=''
cleanup() {
  if [[ -n "$pilot_name" ]]; then docker rm -f "$pilot_name" >/dev/null 2>&1 || true; fi
  if [[ -n "$edge" ]]; then docker rm -f "$edge" >/dev/null 2>&1 || true; fi
  if [[ -n "$pilot_home" ]]; then rm -rf -- "$pilot_home"; fi
  if [[ -n "$object_id" ]]; then docker rm -f -v "$object_id" >/dev/null || true; fi
  if [[ -n "$db_id" ]]; then docker rm -f -v "$db_id" >/dev/null || true; fi
}
trap cleanup EXIT
db_id="$(docker run --rm -d --name "ngertiin-cloud-test-mongo-$nonce" \
  -e GLIBC_TUNABLES=glibc.pthread.rseq=1 -p 127.0.0.1::27017 mongo:8.0.32 --replSet rs0 --bind_ip_all)"
export S3_ACCESS_KEY="$(openssl rand -hex 10)" S3_SECRET_KEY="$(openssl rand -hex 32)"
export RUSTFS_ACCESS_KEY="$S3_ACCESS_KEY" RUSTFS_SECRET_KEY="$S3_SECRET_KEY"
object_id="$(docker run --rm -d --name "ngertiin-cloud-test-s3-$nonce" -p 127.0.0.1::9000 \
  -v "$PWD/deploy/production/rustfs-start.sh:/bootstrap.sh:ro" -e S3_ACCESS_KEY -e S3_SECRET_KEY \
  -e RUSTFS_ACCESS_KEY -e RUSTFS_SECRET_KEY -e S3_ENDPOINT=http://127.0.0.1:9000 -e BUCKETS="$bucket" \
  --entrypoint /bin/sh rustfs/rustfs:1.0.0 /bootstrap.sh)"
retry() {
  for _ in {1..60}; do
    if "$@" >/dev/null 2>&1; then return; fi
    sleep 1
  done
  echo "Local fixture startup timed out" >&2
  return 1
}
retry docker exec "$db_id" mongosh --quiet --eval 'quit(db.adminCommand({ping:1}).ok ? 0 : 1)'
docker exec "$db_id" mongosh --quiet --eval \
  'quit(rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]}).ok ? 0 : 1)'
retry docker exec "$db_id" mongosh --quiet --eval 'quit(db.hello().isWritablePrimary ? 0 : 1)'
retry docker exec "$object_id" test -f /tmp/buckets-ready
mongo="$(docker port "$db_id" 27017/tcp)"
objects="$(docker port "$object_id" 9000/tcp)"
[[ "$mongo" == 127.0.0.1:* && "$objects" == 127.0.0.1:* ]]
cd apps/server
suite() {
  env -i HOME="$HOME" PATH="$PATH" MONGODB_URI="mongodb://$mongo/?replicaSet=rs0&directConnection=true" \
    MONGODB_DB="ngertiin_cloud_test_$(openssl rand -hex 8)" \
    NGERTIIN_FILE_TRANSFER_S3_ACCESS_KEY_ID="$S3_ACCESS_KEY" NGERTIIN_FILE_TRANSFER_S3_SECRET_ACCESS_KEY="$S3_SECRET_KEY" \
    NGERTIIN_FILE_TRANSFER_S3_ENDPOINT="http://$objects" NGERTIIN_FILE_TRANSFER_S3_BUCKET="$bucket" "$@"
}
# A fresh database and server identity per suite keep worker recovery,
# notification delivery and grant revocation independent of test order.
cloud_suite() {
  suite NGERTIIN_CLOUD_ENABLED=1 NGERTIIN_CLOUD_ENROLLMENT=1 NGERTIIN_CLOUD_PROVISIONING=1 \
    NGERTIIN_CLOUD_MANAGED_AI=1 NGERTIIN_CLOUD_FIXTURES=1 \
    NGERTIIN_CLOUD_ADMIN_ORIGIN=http://127.0.0.1:3010 \
    NGERTIIN_CLOUD_OWNER_ID="$(openssl rand -hex 12)" NGERTIIN_CLOUD_OWNER_MFA_KEY="$(openssl rand -hex 32)" \
    NGERTIIN_JWT_SECRET="$(openssl rand -hex 32)" "$@"
}
if [[ -n "$bundle" ]]; then
  # Loopback only. Use the staging routing policy, including the separate
  # signed-upload host, against disposable services with no live credentials.
  pilot_home="$(mktemp -d "${TMPDIR:-/tmp}/ngertiin-pilot.XXXXXXXX")"
  pilot_home="$(cd "$pilot_home" && pwd -P)"
  pilot_name="ngertiin-cloud-pilot-$nonce"
  image='node:22-bookworm@sha256:9e8b1147e80ab337b0f2f41bfac690fea276ca07260da6131096cee403152d63'
  # Prepare the pinned host before opening a timed turn or issuing a join token.
  # Match the staged Node ELF architecture, even on an Apple Silicon developer host.
  case "$(od -An -tx1 -j18 -N2 "$bundle/bin/node" | tr -d '[:space:]')" in
    3e00) platform=linux/amd64 ;;
    b700) platform=linux/arm64 ;;
    *) echo 'Unsupported Linux Computer architecture' >&2; exit 1 ;;
  esac
  docker image inspect --platform "$platform" "$image" >/dev/null 2>&1 || docker pull --platform "$platform" "$image"
  # Exercise the staged Pi and cancellation with loopback only, before joining.
  docker run --platform "$platform" --pull=never --rm --name "$pilot_name" --network=none \
    --read-only --tmpfs /tmp:rw,mode=1777,size=128m --cap-drop=ALL --security-opt=no-new-privileges \
    --cpus=2 --memory=1024m --pids-limit=128 --user node -w /tmp \
    -e HOME=/tmp -e PATH=/opt/ngertiin/bin:/usr/local/bin:/usr/bin:/bin \
    -v "$bundle:/opt/ngertiin:ro" -v "$PWD/../../deploy/cloud/qualification/pi-probe.mjs:/probe.mjs:ro" \
    "$image" /opt/ngertiin/bin/node /probe.mjs
  proxy="$(awk '/^FROM caddy:/{print $2}' ../../deploy/compose/Web.Dockerfile)"
  [[ "$proxy" =~ ^caddy:[^@]+@sha256:[a-f0-9]{64}$ ]]
  awk -v objects="$objects" '
    /^:3000 \{/ {print ":18567 {";print " bind 127.0.0.1";next}
    {gsub("127.0.0.1:3001","127.0.0.1:18569");gsub("backend:3000","127.0.0.1:18568");gsub("rustfs:9000",objects);print}
  ' ../../deploy/cloud/Caddyfile > "$pilot_home/Caddyfile"
  edge="$(docker run -d --rm --network host -v "$pilot_home/Caddyfile:/etc/caddy/Caddyfile:ro" \
    -e CLOUD_APP_HOST=127.0.0.1 -e CLOUD_FILES_HOST=localhost "$proxy" caddy run --config /etc/caddy/Caddyfile)"
  retry docker exec "$edge" sh -c 'wget --spider -T 1 -t 1 http://127.0.0.1:18567/not-ready 2>&1|grep -q "502"'
  cloud_suite NGERTIIN_CLOUD_AI_BASE_URL=https://fixture.example/v1 NGERTIIN_CLOUD_AI_API_KEY=fixture-no-key \
    NGERTIIN_CLOUD_AI_MODEL=deepseek-flash-test NODE_ENV=test HOME="$pilot_home" PORT=18567 \
    NGERTIIN_AUTH_BASE_URL=http://127.0.0.1:18567 NGERTIIN_PUBLIC_BACKEND_URL=http://127.0.0.1:18567 \
    NGERTIIN_BACKEND_URL=http://127.0.0.1:18567 NGERTIIN_FILE_TRANSFER_S3_PUBLIC_ENDPOINT=http://localhost:18567 \
    DOCKER_DEFAULT_PLATFORM="$platform" PILOT_CONTAINER="$pilot_name" PILOT_IMAGE="$image" PILOT_BUNDLE="$bundle" PILOT_HOME="$pilot_home" \
    bun --no-env-file scripts/cloud-pilot.ts
  exit 0
fi
suite NGERTIIN_INSTANCE_MODE=single_org bun --no-env-file test --timeout 20000 src/lib/billing/upgrade.integration.test.ts
suite NGERTIIN_INSTANCE_MODE=multi_tenant NGERTIIN_CLOUD_ENABLED=0 \
  bun --no-env-file test --timeout 20000 src/lib/billing/upgrade.integration.test.ts
suite NGERTIIN_CLOUD_ENABLED=1 NGERTIIN_CLOUD_ENROLLMENT=1 NGERTIIN_CLOUD_PROVISIONING=1 \
  NGERTIIN_CLOUD_MANAGED_AI=1 NGERTIIN_CLOUD_FIXTURES=1 \
  bun --no-env-file test --timeout 20000 src/lib/billing/cloud.integration.test.ts
# Restore the same namespace subset as staging into an empty database,
# with a fresh signing identity and execution disabled.
source_db="ngertiin_cloud_test_$(openssl rand -hex 8)"
restored_db="ngertiin_cloud_test_$(openssl rand -hex 8)"
cloud_suite MONGODB_DB="$source_db" NODE_ENV=test NGERTIIN_CLOUD_AI_BASE_URL=https://fixture.example/v1 \
  NGERTIIN_CLOUD_AI_API_KEY=fixture-no-key NGERTIIN_CLOUD_AI_MODEL=deepseek-flash-test bun --no-env-file scripts/cloud-restore-fixture.ts seed
docker exec "$db_id" mongodump --quiet --db="$source_db" --archive --gzip |
  docker exec -i "$db_id" mongorestore --quiet --stopOnError --archive --gzip \
    --nsFrom="$source_db.*" --nsTo="$restored_db.*" --nsInclude="$source_db.cloud_*" \
    --nsInclude="$source_db.users" --nsInclude="$source_db.teams" \
    --nsExclude="*.cloud_downloads" --nsExclude="*.cloud_private_exports" --nsExclude="*.cloud_routine_notices"
cloud_suite MONGODB_DB="$restored_db" NODE_ENV=test NGERTIIN_CLOUD_GLOBAL_STOP=1 \
  NGERTIIN_CLOUD_ENROLLMENT=0 NGERTIIN_CLOUD_MANAGED_AI=0 NGERTIIN_CLOUD_PROVISIONING=0 \
  bun --no-env-file scripts/cloud-restore-fixture.ts verify
for group in owner delivery; do
  cloud_suite bun --no-env-file test --timeout 20000 "src/lib/cloud-admin/$group.integration.test.ts"
done
for file in src/lib/managed-ai/managed.integration.test.ts src/lib/cloud-compute/*.integration.test.ts; do
  cloud_suite NGERTIIN_CLOUD_AI_BASE_URL=https://fixture.example/v1 NGERTIIN_CLOUD_AI_API_KEY=fixture-no-key \
    NGERTIIN_CLOUD_AI_MODEL=deepseek-flash-test bun --no-env-file test --timeout 20000 "$file"
done
cloud_suite bun --no-env-file test --isolate --timeout 20000 src/lib/managed-ai/receipt.test.ts \
  src/lib/cloud-admin/fleet*.test.ts src/lib/cloud-compute/exit/*.test.ts src/lib/cloud-compute/instabox.test.ts \
  src/lib/cloud-compute/qualification.test.ts src/routes/agent/managed-task-send.test.ts
