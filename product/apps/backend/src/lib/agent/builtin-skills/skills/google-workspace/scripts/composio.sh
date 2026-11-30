#!/usr/bin/env bash
# Runs one Gmail, Google Drive or Google Calendar tool through the session owner's Composio
# connection and prints Composio's JSON answer ({successful, data, error}).
set -euo pipefail
if [[ -n "${OPENAB_CREDENTIALS_DIR:-}" ]]; then
  NGERTIIN_TOKEN=$(cat "$OPENAB_CREDENTIALS_DIR/NGERTIIN_TOKEN" 2>/dev/null || true)
  export NGERTIIN_TOKEN
fi

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "Usage: composio.sh <teamId> <GMAIL_…|GOOGLEDRIVE_…|GOOGLECALENDAR_… tool> ['<arguments JSON>']" >&2
  exit 2
fi
if [ -z "${NGERTIIN_TOKEN:-}" ]; then
  echo "NGERTIIN_TOKEN is not set; this only works inside a Ngertiin agent conversation" >&2
  exit 1
fi

base="${NGERTIIN_BACKEND_URL:-${NGERTIIN_API_URL:?Configure NGERTIIN_BACKEND_URL or NGERTIIN_API_URL}}"
team_enc="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1")"
body="$(python3 -c 'import json, sys; print(json.dumps({"tool": sys.argv[1], "arguments": json.loads(sys.argv[2])}))' "$2" "${3:-{\}}")"

curl -sS --fail-with-body --max-time 120 \
  -H @<(printf 'Authorization: Bearer %s\n' "${NGERTIIN_TOKEN}") \
  -H "Content-Type: application/json" \
  -d "$body" \
  "${base%/}/teams/${team_enc}/composio/execute"
echo
