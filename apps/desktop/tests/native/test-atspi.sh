#!/bin/bash
set -eu
test "${NGERTIIN_TEST_SESSION:-}" = 1
cd "$(dirname "$0")/../../src-tauri"
fixture=$(mktemp -d)
gcc -Wall -Wextra ../tests/native/editor.c -o "$fixture/ngertiin-test-editor" $(pkg-config --cflags --libs gtk+-3.0)
NO_AT_BRIDGE=0 "$fixture/ngertiin-test-editor" &
editor=$!
trap 'kill "$editor" 2>/dev/null || true; wait "$editor" 2>/dev/null || true; rm -rf "$fixture"' EXIT
timeout 8 xdotool search --sync --onlyvisible --pid "$editor" --name "Disposable editor" windowfocus
sleep 1
cargo test --locked --lib native_editor_input_and_scope -- --ignored
