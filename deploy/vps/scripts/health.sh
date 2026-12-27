#!/usr/bin/env bash
set -euo pipefail
probe() {
  curl -fsS --max-time 6 -o /dev/null -H 'Host: app.ngerti.in' "http://127.0.0.1:29500/$1"
}
probe ''
probe health/ready
probe health/redis
for path in admin internal/; do
  [[ $(curl -sS --max-time 6 -o /dev/null -w '%{http_code}' -H 'Host: app.ngerti.in' "http://127.0.0.1:29500/$path") == 404 ]]
done
curl -fsS --max-time 6 --cacert private/admin-ca.pem --connect-to admin.ngerti.in:443:127.0.0.1:29445 https://admin.ngerti.in/ -o /dev/null
preflight() {
  curl -sS --max-time 6 -o /dev/null -H 'Host: files.ngerti.in' -H "Origin: $1" \
    -H 'Access-Control-Request-Method: PUT' -X OPTIONS http://127.0.0.1:29500/cloud-transfers/transfers/probe "${@:2}"
}
[[ $(preflight https://app.ngerti.in -f -w '%header{access-control-allow-origin}') == https://app.ngerti.in ]]
[[ $(preflight https://example.org -w '%{http_code}') == 403 ]]
