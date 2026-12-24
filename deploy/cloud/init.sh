#!/usr/bin/env bash
set -euo pipefail
umask 077
target=${1:-.env}
set -C
{
  printf '%s\n' 'CLOUD_APP_HOST=workspace.cloud.invalid' 'CLOUD_FILES_HOST=files.cloud.invalid' \
    'CLOUD_BACKEND_IMAGE=ngertiin-cloud1-backend:local' 'CLOUD_WEB_IMAGE=ngertiin-cloud1-web:local' \
    'CLOUD_PORT=18443' 'CLOUD_STOP=1' 'CLOUD_ENROLLMENT=0' 'CLOUD_MANAGED_AI=0' 'CLOUD_PROVISIONING=0'
  for name in MONGO_ROOT MONGO_KEY REDIS_KEY JWT_KEY RUNTIME_KEY DATABASE_KEY JOURNAL_KEY S3_KEY; do
    printf 'CLOUD_%s=%s\n' "$name" "$(openssl rand -hex 32)"
  done
  printf 'CLOUD_S3_USER=%s\n' "$(openssl rand -hex 10)"
} > "$target"
