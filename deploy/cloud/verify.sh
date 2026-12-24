#!/usr/bin/env bash
# Disposable integration checks. Never reuse the staging or developer databases.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
nonce="$(openssl rand -hex 8)"
db_id=''
object_id=''
cleanup() {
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
  -e RUSTFS_ACCESS_KEY -e RUSTFS_SECRET_KEY -e S3_ENDPOINT=http://127.0.0.1:9000 -e BUCKETS=cloud-test \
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
    NGERTIIN_FILE_TRANSFER_S3_ENDPOINT="http://$objects" NGERTIIN_FILE_TRANSFER_S3_BUCKET=cloud-test "$@"
}
suite NGERTIIN_INSTANCE_MODE=single_org bun --no-env-file test --timeout 20000 src/lib/billing/upgrade.integration.test.ts
suite NGERTIIN_INSTANCE_MODE=multi_tenant NGERTIIN_CLOUD_ENABLED=0 \
  bun --no-env-file test --timeout 20000 src/lib/billing/upgrade.integration.test.ts
suite NGERTIIN_CLOUD_ENABLED=1 NGERTIIN_CLOUD_ENROLLMENT=1 NGERTIIN_CLOUD_PROVISIONING=1 \
  NGERTIIN_CLOUD_MANAGED_AI=1 NGERTIIN_CLOUD_FIXTURES=1 \
  bun --no-env-file test --timeout 20000 src/lib/billing/cloud.integration.test.ts
suite NGERTIIN_CLOUD_ENABLED=1 NGERTIIN_CLOUD_ENROLLMENT=1 NGERTIIN_CLOUD_PROVISIONING=1 \
  NGERTIIN_CLOUD_MANAGED_AI=1 NGERTIIN_CLOUD_FIXTURES=1 \
  NGERTIIN_CLOUD_ADMIN_ORIGIN=http://127.0.0.1:3010 \
  NGERTIIN_CLOUD_OWNER_ID="$(openssl rand -hex 12)" NGERTIIN_CLOUD_OWNER_MFA_KEY="$(openssl rand -hex 32)" \
  bun --no-env-file test --timeout 20000 src/lib/cloud-admin/owner.integration.test.ts
suite NGERTIIN_CLOUD_ENABLED=1 NGERTIIN_CLOUD_ENROLLMENT=1 NGERTIIN_CLOUD_PROVISIONING=1 \
  NGERTIIN_CLOUD_MANAGED_AI=1 NGERTIIN_CLOUD_FIXTURES=1 \
  NGERTIIN_CLOUD_ADMIN_ORIGIN=http://127.0.0.1:3010 \
  NGERTIIN_CLOUD_OWNER_ID="$(openssl rand -hex 12)" NGERTIIN_CLOUD_OWNER_MFA_KEY="$(openssl rand -hex 32)" \
  NGERTIIN_CLOUD_AI_BASE_URL=https://fixture.example/v1 NGERTIIN_CLOUD_AI_API_KEY=fixture-no-key \
  NGERTIIN_CLOUD_AI_MODEL=deepseek-flash-test bun --no-env-file test --timeout 20000 src/lib/managed-ai/managed.integration.test.ts src/lib/managed-ai/receipt.test.ts
