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
# Ubuntu 26 maps F9 to several levels. xdotool can silently press Alt
# as well when resolving the name. Use the unmodified physical key.
f9=$(xmodmap -pk | awk '$2=="0xffc6" && $3=="(F9)" && !found { print $1; found=1 }')
[[ "$f9" =~ ^[0-9]+$ ]]
xdotool key "ctrl+shift+$f9"
sleep .25
