#!/bin/sh
# Runs only inside the short-lived Ubuntu rootfs used by the Windows CI job.
# The Windows process uses its own System32 OpenSSH client for every attempt.
set -eu
test "$(id -u)" = 0
test "$#" -eq 2
case "$1" in *[!0-9]*|'') exit 1;; esac
test "$1" -gt 1024 && test "$1" -lt 65536
case "$2" in *[!A-Za-z0-9+/=]*|'') exit 1;; esac
test -f /etc/lsb-release
test ! -e /etc/ssh/sshd_config
export DEBIAN_FRONTEND=noninteractive
# Do not start the package's system-wide daemon.
printf '#!/bin/sh\nexit 101\n' >/usr/sbin/policy-rc.d
chmod 755 /usr/sbin/policy-rc.d
apt-get -qq -o Acquire::Retries=3 update >&2
apt-get -qq -o Acquire::Retries=3 install -y --no-install-recommends openssh-server curl ca-certificates >&2
useradd --create-home --password '*' --shell /bin/sh fixture
mkdir -p /run/sshd
install -d -m 700 -o fixture -g fixture /home/fixture/.ngertiin-ssh-test/remote
printf 'ssh-ed25519 %s\n' "$2" >/etc/ssh/fixture.pub
cat >/etc/ssh/fixture.conf <<EOF
ListenAddress 127.0.0.1
Port $1
HostKey /etc/ssh/ssh_host_ed25519_key
PidFile /run/fixture.pid
AuthorizedKeysFile /etc/ssh/fixture.pub
AllowUsers fixture
AuthenticationMethods publickey
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
DisableForwarding yes
PermitTTY no
PermitUserRC no
ForceCommand /usr/bin/env HOME=/home/fixture/.ngertiin-ssh-test/remote /bin/sh -s
EOF
/usr/sbin/sshd -t -f /etc/ssh/fixture.conf
cat /etc/ssh/ssh_host_ed25519_key.pub
