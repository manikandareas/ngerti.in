#!/bin/bash
# Drive only the disposable profile's native file chooser on a test display.
set -euo pipefail
test "$NGERTIIN_TEST_DISPLAY" = 1
test -d "$2"
test ! -e "$2/ngertiin-private-export.zip"
for _ in {1..120}; do
  for window in $(xdotool search --onlyvisible --name '^Save private export$' || true); do
    pid=$(xdotool getwindowpid "$window" 2>/dev/null) || continue
    IFS= read -r -d '' executable < "/proc/$pid/cmdline" || continue
    test "$executable" = "$1" || continue
    grep -Fzxq -- "NGERTIIN_DESKTOP_HOME=$2" "/proc/$pid/environ" || continue
    grep -Fzxq -- "HOME=$2" "/proc/$pid/environ" || continue
    # GTK can map before it finishes selecting the suggested name.
    sleep 0.7
    xdotool windowfocus --sync "$window"
    test "$(xdotool getwindowfocus)" = "$window" || continue
    # The GTK chooser on 26.04 can consume Escape in the location entry.
    # Use the standard buttons on this fixed-size, unscaled Xvfb session.
    eval "$(xdotool getwindowgeometry --shell "$window")"
    (( WIDTH > 500 && HEIGHT > 300 ))
    if test "$3" = cancel; then
      xdotool mousemove --window "$window" $((WIDTH-143)) $((HEIGHT-23)) click 1
    else
      test "$3" = save
      # Use the proposed ZIP name in the disposable GTK home.
      test ! -e "$2/ngertiin-private-export.zip"
      xdotool mousemove --window "$window" $((WIDTH-50)) $((HEIGHT-23)) click 1
    fi
    for _ in {1..50}; do
      if ! xdotool search --onlyvisible --name '^Save private export$' | grep -Fxq "$window"; then
        echo "Completed the $3 dialog in the installed client."
        exit
      fi
      sleep 0.1
    done
    echo "The installed application's $3 dialog stayed open." >&2
    exit 1
  done
  sleep 0.1
done
echo "The installed application's ZIP file dialog was not found." >&2
exit 1
