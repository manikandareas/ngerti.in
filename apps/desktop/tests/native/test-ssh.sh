#!/bin/bash
# Disposable host and user keys. Do not start the system daemon or import
# agent state, existing SSH configuration or known hosts from the account.
set -euo pipefail
test "${NGERTIIN_TEST_SESSION:-}" = 1
test "$(id -u)" != 0
cd "$(dirname "$0")/../../src-tauri"
umask 077
unset SSH_AUTH_SOCK SSH_AGENT_PID
root=$(mktemp -d "$HOME/.ngertiin-ssh-XXXXXXXX")
cleanup() {
  if [[ -n "${daemon:-}" ]]; then
    kill "$daemon" 2>/dev/null || true
    wait "$daemon" 2>/dev/null || true
  fi
  rm -rf -- "$root"
}
trap cleanup EXIT
mkdir "$root/remote"
port=$(python3 -c 'import socket
with socket.socket() as s:
 s.bind(("127.0.0.1",0))
 print(s.getsockname()[1])')
for name in client host; do
  ssh-keygen -qt ed25519 -N "" -f "$root/$name"
done
cat >"$root/sshd_config" <<EOF
ListenAddress 127.0.0.1
Port $port
HostKey "$root/host"
PidFile "$root/server.pid"
AuthorizedKeysFile "$root/client.pub"
AllowUsers $(id -un)
AuthenticationMethods publickey
PasswordAuthentication no
KbdInteractiveAuthentication no
DisableForwarding yes
PermitTTY no
PermitUserRC no
ForceCommand /usr/bin/env HOME='$root/remote' /bin/sh -s
EOF
cat >"$root/client_config" <<EOF
Host 127.0.0.1
  IdentityFile "$root/client"
  IdentitiesOnly yes
  UserKnownHostsFile "$root/known"
  GlobalKnownHostsFile /dev/null
  CheckHostIP yes
EOF
/usr/sbin/sshd -D -e -f "$root/sshd_config" 2>"$root/server.log" &
daemon=$!
for _ in {1..80}; do
  if [[ -e "$root/server.pid" ]]; then break; fi
  sleep 0.05
done
test -e "$root/server.pid"
kill -0 "$daemon"
export NGERTIIN_TEST_SSH="$root" NGERTIIN_TEST_SSH_PORT="$port"
cargo test --locked --lib openssh_to_disposable_unix -- --ignored --nocapture
