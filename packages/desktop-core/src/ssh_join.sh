set -e
# From Ngertiin apps/desktop/electron/main/ssh-join-core.ts.
installer=$(curl -fsSL "$NGERTIIN_API_URL/cli/install")
printf '%s\n' "$installer" | PATH="$HOME/.local/bin:$PATH" NGERTIIN_API_URL="$NGERTIIN_API_URL" sh
test -x "$HOME/.local/bin/ngertiin" || { echo "The Ngertiin CLI did not install." >&2; exit 1; }
(
    trap '' HUP
    export NGERTIIN_API_URL NGERTIIN_JOIN_TOKEN
    exec "$HOME/.local/bin/ngertiin" agent
) >"$HOME/.ngertiin-agent.log" 2>&1 </dev/null &
agent=$!
unset NGERTIIN_JOIN_TOKEN
cred="$HOME/.local/share/ngertiin/agent/device-credential.json"
sleep 5
i=0
while [ "$i" -lt 60 ] && [ ! -s "$cred" ] && kill -0 "$agent" 2>/dev/null; do
    sleep 1
    i=$((i+1))
done
[ -s "$cred" ] || kill -0 "$agent" 2>/dev/null || exit 1
echo "Started the Ngertiin agent. Its log is ~/.ngertiin-agent.log."
sed -n 's/.*"deviceId": *"\([^"]*\)".*/Device: \1/p' "$cred" 2>/dev/null || true
