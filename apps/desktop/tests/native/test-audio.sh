#!/bin/bash
# This Xvfb session has a private PulseAudio daemon. Never load a physical
# source, use the logged-in user's daemon, or write a recording to disk.
set -euo pipefail
test "$NGERTIIN_TEST_DISPLAY" = 1
umask 077
audio=$(mktemp -d)
export PULSE_SERVER="unix:$audio/native" PULSE_SOURCE=TestMic
export PULSE_RUNTIME_PATH="$audio" PULSE_STATE_PATH="$audio" PULSE_COOKIE="$audio/cookie"
export NGERTIIN_TEST_AUDIO=1
HOME="$audio" pulseaudio -n --daemonize=no --use-pid-file=no --exit-idle-time=-1 \
  --disable-shm --disallow-module-loading --log-level=0 \
  -L "module-native-protocol-unix auth-cookie=$PULSE_COOKIE" \
  -L "module-null-sink sink_name=TestAudio" \
  -L "module-remap-source master=TestAudio.monitor source_name=TestMic" \
  -L "module-sine sink=TestAudio" &
daemon=$!
trap 'kill "$daemon" 2>/dev/null || true; wait "$daemon" || true; rm -rf -- "$audio"' EXIT
for _ in {1..50}; do
  if test -S "$audio/native"; then break; fi
  sleep .1
done
test "$(HOME="$audio" pactl get-default-source)" = TestMic
"$@"
