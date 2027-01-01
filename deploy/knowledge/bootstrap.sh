#!/bin/bash
set -euo pipefail
umask 077
rm -f /tmp/ready
key=/data/configdb/replica.key
secret=/etc/mongot/secrets/passwordFile
if [[ ! -s $key ]]; then openssl rand -base64 48 > "$key"; fi
if [[ ! -s $secret ]]; then openssl rand -hex 32 | tr -d '\n' > "$secret"; fi
chown mongodb:mongodb "$key"
chmod 400 "$key" "$secret"

/usr/local/bin/docker-entrypoint.sh mongod --bind_ip_all --replSet rs0 --keyFile "$key" \
  --setParameter searchIndexManagementHostAndPort=localhost:27028 \
  --setParameter mongotHost=localhost:27028 --setParameter useGrpcForSearch=true \
  --setParameter skipAuthenticationToSearchIndexManagementServer=false \
  --setParameter searchTLSMode=disabled &
child=$!
trap 'kill -TERM "$child"; wait "$child"' TERM INT
for attempt in {1..60}; do
  kill -0 "$child" || exit 1
  if mongosh 'mongodb://127.0.0.1:27017/admin?directConnection=true&serverSelectionTimeoutMS=1500' --quiet --eval '
    if (!db.auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD)) quit(1);
    try { rs.status() } catch (e) {
      if (e.code !== 94) throw e;
      rs.initiate({_id:"rs0", members:[{_id:0,host:"localhost:27017"}]});
    }
    if (!db.hello().isWritablePrimary) quit(1);
    if (!db.getUser("mongotUser")) db.createUser({
      user:"mongotUser", pwd:require("fs").readFileSync("/etc/mongot/secrets/passwordFile","utf8"),
      roles:["searchCoordinator"]
    });
    if (!db.getUser("knowledge")) db.createUser({
      user:"knowledge",pwd:process.env.KNOWLEDGE_DB_PASSWORD,
      roles:[{role:"readWrite", db:"ngertiin_knowledge_test"}]
    });
  ' >/dev/null 2>&1; then
    touch /tmp/ready
    wait "$child"
    exit $?
  fi
  sleep 1
done
echo 'Database initialization timed out' >&2
kill -TERM "$child"
wait "$child"
exit 1
