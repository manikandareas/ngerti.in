#!/usr/bin/env bash
# One engine at a time; run in a separate process group for unattended work.
set -u
cd "$(dirname "$0")/.." || exit 1
label="${1:-}"
[[ "$label" =~ ^[a-zA-Z0-9_-]+$ ]] || { echo "Usage: benchmark/soak-sequential.sh <label>"; exit 2; }
: "${BENCHMARK_DIST:?Set the absolute path to a pinned fixture build}"
: "${TAURI_BENCHMARK_BINARY:?Set the existing debug Tauri executable}"
export BENCHMARK_SOAK_DURATION_MS="${BENCHMARK_SOAK_DURATION_MS:-$(node -p "require('./benchmark/window-parameters.json').soakDurationMs")}"
export BENCHMARK_SOAK_INTERVAL_MS="${BENCHMARK_SOAK_INTERVAL_MS:-$(node -p "require('./benchmark/window-parameters.json').soakIntervalMs")}"
mkdir -p benchmark/results
status_file="benchmark/results/$label-job.json"
write_status() {
  printf '{"pid":%s,"label":"%s","chromium":"%s","tauri":"%s","updatedAt":"%s","durationPerEngineMs":%s}\n' \
    "$$" "$label" "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$BENCHMARK_SOAK_DURATION_MS" > "$status_file.tmp"
  mv "$status_file.tmp" "$status_file"
}
chromium=running
tauri=queued
trap 'write_status "$chromium" stopped; exit 143' TERM INT
run() {
  if [[ "$(uname)" == Darwin ]] && command -v caffeinate >/dev/null; then
    caffeinate -i "$@"
  else
    "$@"
  fi
}
write_status "$chromium" "$tauri"
if run node benchmark/run.mjs "$label" chromium; then chromium=completed; else chromium=failed; fi
tauri=running
write_status "$chromium" "$tauri"
# WKWebView suspends work when fully occluded; preserve the display during native measurement.
if [[ "$(uname)" == Darwin ]] && command -v caffeinate >/dev/null; then
  if caffeinate -d -i node benchmark/native-run.mjs "$label"; then tauri=completed; else tauri=failed; fi
else
  if node benchmark/native-run.mjs "$label"; then tauri=completed; else tauri=failed; fi
fi
write_status "$chromium" "$tauri"
[[ "$chromium" == completed && "$tauri" == completed ]]
