#!/bin/bash
# This test owns a private Xvfb session. Check the PID and exact installed
# executable before clicking the fixture's one-shot consent dialog.
set -eu
test "$NGERTIIN_TEST_DISPLAY" = 1
test "$#" = 1
window=$(timeout 18 xdotool search --onlyvisible --sync --name '^Ngertiin · Computer Use$' | head -1)
pid=$(xdotool getwindowpid "$window")
IFS= read -r -d '' executable < "/proc/$pid/cmdline"
test "$executable" = "$1"
eval "$(xdotool getwindowgeometry --shell "$window")"
xdotool windowraise "$window" sleep 0.5 mousemove --window "$window" $((WIDTH / 4)) $((HEIGHT - 17)) click 1
