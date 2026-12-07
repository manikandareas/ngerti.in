#!/usr/bin/env bash
# Generates deploy/production/.env from .env.example with fresh cryptographic
# secrets (mode 0600). Never overwrites an existing .env file.
set -euo pipefail

cd "$(dirname "$0")"

if [ -e .env ]; then
  echo ".env already exists; move or remove it first before regenerating." >&2
  exit 1
fi

command -v openssl >/dev/null 2>&1 || { echo "openssl is required" >&2; exit 1; }

hex() { openssl rand -hex "$1"; }
b64_32() { openssl rand -base64 32 | tr -d '\n'; }
es256_key_b64() {
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 2>/dev/null \
    | base64 | tr -d '\n'
}

set_key() {
  local key="$1"
  local value="$2"
  local tmp="${3}"
  awk -v k="$key" -v v="$value" '
    BEGIN { FS="="; replaced=0 }
    $1 == k { print k "=" v; replaced=1; next }
    { print }
    END { if (!replaced) print k "=" v }
  ' "$tmp" > "${tmp}.next"
  mv "${tmp}.next" "$tmp"
}

umask 077
tmp_env="$(mktemp .env.tmp.XXXXXX)"
trap 'rm -f "$tmp_env" "${tmp_env}.next"' EXIT

cp .env.example "$tmp_env"
set_key MONGO_PASSWORD "$(hex 24)" "$tmp_env"
set_key REDIS_PASSWORD "$(hex 24)" "$tmp_env"
set_key S3_SECRET_KEY "$(hex 32)" "$tmp_env"
set_key NGERTIIN_JWT_SECRET "$(hex 32)" "$tmp_env"
set_key OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY "$(b64_32)" "$tmp_env"
set_key DATABASE_CREDENTIAL_ENCRYPTION_KEY "$(b64_32)" "$tmp_env"
set_key NGERTIIN_INTERNAL_TOKEN_PRIVATE_KEY_BASE64 "$(es256_key_b64)" "$tmp_env"
set_key JOURNAL_HMAC_KEY "$(hex 32)" "$tmp_env"
set_key NGERTIIN_RUNTIME_AUTH_KEY "$(hex 32)" "$tmp_env"
set_key NGERTIIN_ORG_RUNTIME_AUTH_KEY "$(hex 32)" "$tmp_env"

chmod 600 "$tmp_env"
mv "$tmp_env" .env
trap - EXIT

echo "Wrote $(pwd)/.env (mode 0600)."
echo "Next: fill in NGERTIIN_APP_HOST, NGERTIIN_FILES_HOST, ACME_EMAIL, RESEND_API_KEY, NGERTIIN_EMAIL_FROM (and optional NGERTIIN_COMPOSIO_API_KEY), then run ./preflight.sh."
