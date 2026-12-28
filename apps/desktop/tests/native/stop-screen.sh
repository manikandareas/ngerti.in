#!/bin/bash
# The parent starts this program only on a private disposable Xvfb display.
set -euo pipefail
test "$NGERTIIN_TEST_DISPLAY" = 1
title="Desktop stop test $$"
xmessage -title "$title" -timeout 9 "Disposable foreground window" &
child=$!
trap 'kill "$child" 2>/dev/null || true; wait "$child" 2>/dev/null || true' EXIT
window=$(timeout 6 xdotool search --onlyvisible --sync --name "^$title$" | head -1)
xdotool windowraise "$window" windowfocus --sync "$window"
test "$(xdotool getwindowfocus -f)" = "$window"
xdotool key ctrl+shift+F9
sleep .25
