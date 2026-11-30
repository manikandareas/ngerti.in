#!/bin/sh
# Installs or updates the `ngertiin` CLI from the newest release:
#
#   curl -fsSL ${NGERTIIN_API_URL}/cli/install | sh
#
# and joins this machine as one of your computers with a one-time token:
#
#   curl -fsSL ${NGERTIIN_API_URL}/cli/install | sh -s -- --join TOKEN [--api-url URL]
#
# NGERTIIN_VERSION=X.Y.Z pins a version, NGERTIIN_INSTALL_DIR changes where it
# goes (default ~/.local/bin), NGERTIIN_DOWNLOAD_URL points at a mirror of the
# release assets, NGERTIIN_LATEST_URL at another backend's /cli/latest, and
# NGERTIIN_NO_MODIFY_PATH=1 leaves your shell profile alone.
set -eu

DIR=${NGERTIIN_INSTALL_DIR:-$HOME/.local/bin}
VERSION=${NGERTIIN_VERSION:-}
JOIN=

fail() {
  echo "ngertiin install: $*" >&2
  exit 1
}

# The usage message names no argument, so a misplaced token is never printed.
while [ $# -gt 0 ]; do
  case "$#:$1" in
    1:*) fail "usage: sh -s -- --join TOKEN [--api-url URL]" ;;
    *:--join) JOIN=$2 ;;
    *:--api-url) export NGERTIIN_API_URL="$2" ;;
    *) fail "usage: sh -s -- --join TOKEN [--api-url URL]" ;;
  esac
  shift 2
done

case "$(uname -s)" in
  Darwin) os=apple-darwin ;;
  Linux) if getconf GNU_LIBC_VERSION >/dev/null 2>&1; then os=unknown-linux-gnu; else os=unknown-linux-musl; fi ;;
  *) fail "unsupported system $(uname -s); build from source in apps/cli" ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x86_64 ;;
  arm64 | aarch64) arch=aarch64 ;;
  *) fail "unsupported architecture $(uname -m)" ;;
esac
target="$arch-$os"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

if [ -z "$VERSION" ]; then
  # Asked of Ngertiin rather than the GitHub API, which rate-limits shared IPs.
  latest=${NGERTIIN_LATEST_URL:-${NGERTIIN_API_URL:?Set NGERTIIN_API_URL to your server}/cli/latest}
  VERSION=$(curl -fsS "$latest" 2>"$tmp/latest.err") ||
    fail "could not look up the newest version at $latest: $(cat "$tmp/latest.err")
Set NGERTIIN_VERSION=X.Y.Z to install a release hosted on your server."
  case "$VERSION" in
    [0-9]*.[0-9]*.[0-9]*) ;;
    *) fail "unexpected answer from $latest: $VERSION" ;;
  esac
fi

base=${NGERTIIN_DOWNLOAD_URL:-${NGERTIIN_API_URL:?Set NGERTIIN_API_URL to your server}/cli/releases/$VERSION}
asset="ngertiin-$target.tar.gz"
echo "Installing ngertiin $VERSION ($target) into $DIR"
curl -fsSL "$base/$asset" -o "$tmp/$asset" || fail "could not download $base/$asset"
curl -fsSL "$base/$asset.sha256" -o "$tmp/$asset.sha256" || fail "could not download the checksum"
expected=$(cut -d ' ' -f 1 "$tmp/$asset.sha256")
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$tmp/$asset" | cut -d ' ' -f 1)
else
  actual=$(shasum -a 256 "$tmp/$asset" | cut -d ' ' -f 1)
fi
[ "$expected" = "$actual" ] || fail "checksum mismatch for $asset"

tar -xzf "$tmp/$asset" -C "$tmp"
mkdir -p "$DIR"
# Moved into place rather than overwritten, so a running ngertiin keeps working.
mv "$tmp/ngertiin" "$DIR/ngertiin.new"
chmod 755 "$DIR/ngertiin.new"
mv -f "$DIR/ngertiin.new" "$DIR/ngertiin"

echo "Installed $("$DIR/ngertiin" --version)"
# Like rustup and bun, put $DIR on PATH for new shells by adding one line to the
# login shell's profile, once.
line="export PATH=\"$DIR:\$PATH\""
case "${SHELL:-}" in
  *zsh) profile=${ZDOTDIR:-$HOME}/.zprofile ;;
  *bash)
    # A login bash reads only the first of these that exists.
    profile=$HOME/.profile
    for f in "$HOME/.bash_login" "$HOME/.bash_profile"; do
      if [ -f "$f" ]; then profile=$f; fi
    done
    ;;
  *) profile=$HOME/.profile ;;
esac
case ":$PATH:" in
  *":$DIR:"*) ;;
  *)
    if [ "${NGERTIIN_NO_MODIFY_PATH:-}" != 1 ] &&
      { grep -qsxF "$line" "$profile" || printf '\n%s\n' "$line" >>"$profile"; }; then
      echo "Added $DIR to PATH in $profile; open a new shell to run \`ngertiin\`."
    else
      echo "warning: $DIR is not on your PATH, so \`ngertiin\` will not be found. Add it, e.g. in your shell profile:" >&2
      echo "  $line" >&2
    fi
    ;;
esac

# Started here by its path, since this shell's PATH change cannot reach the caller's.
if [ -n "$JOIN" ]; then
  rm -rf "$tmp"
  NGERTIIN_JOIN_TOKEN=$JOIN exec "$DIR/ngertiin" agent
fi
