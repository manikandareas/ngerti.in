#!/bin/bash
# Only respond to the installed test client on its own private display.
set -euo pipefail
test "$2" = quit || test "$NGERTIIN_TEST_AUDIO" = 1
test "$NGERTIIN_TEST_DISPLAY" = 1
for _ in {1..80}; do
  for window in $(xdotool search --onlyvisible --name '^Ngertiin$' || true); do
    pid=$(xdotool getwindowpid "$window" 2>/dev/null) || continue
    IFS= read -r -d '' executable < "/proc/$pid/cmdline" || continue
    test "$executable" = "$1" || continue
    eval "$(xdotool getwindowgeometry --shell "$window")"
    if test "$2" = quit && (( WIDTH > 700 )); then
      grep -Fzxq -- "NGERTIIN_DESKTOP_HOME=$3" "/proc/$pid/environ" || continue
      xdotool windowfocus --sync "$window"
      test "$(xdotool getwindowfocus)" = "$window" || continue
      xdotool key ctrl+q
      exit
    fi
    if test "$2" = focus && (( WIDTH > 700 )); then
      xdotool windowfocus "$window"
      exit
    fi
    (( WIDTH < 700 && HEIGHT < 310 )) || continue
    case "$2" in
      deny) xdotool windowfocus "$window" key Escape ;;
      allow) xdotool windowraise "$window" sleep .3 mousemove --window "$window" $((WIDTH / 4)) $((HEIGHT - 17)) click 1 ;;
      *) continue ;;
    esac
    exit
  done
  sleep .15
done
exit 1
