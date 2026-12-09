#!/bin/sh
# Build the selected runtime from the same checkout and agent archive.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
cd "$root"
image=${1:?Usage: build-runtime-image.sh image-tag [codex|cloud-computer]}
provider=${2:-codex}
test "$(uname -s)" = Linux || { echo "Build the runtime image on a native Linux runner." >&2; exit 1; }
case "$(uname -m)" in
  x86_64) platform=linux-x64 ;;
  aarch64) platform=linux-arm64 ;;
  *) echo "Unsupported Linux architecture." >&2; exit 1 ;;
esac
work=$(mktemp -d)
container=
trap 'if [ -n "$container" ]; then docker rm "$container" >/dev/null; fi; rm -rf "$work"' EXIT
base="ngertiin-openab:$(git rev-parse --short HEAD)"
docker build -t "$base" apps/runtime/openab
container=$(docker create "$base" /usr/local/bin/openab)
docker cp "$container:/usr/local/bin/openab" "$work/openab"
docker rm "$container" >/dev/null
container=
NGERTIIN_CLI_RELEASE_DIR="$work/releases" NGERTIIN_OPENAB_BINARY="$work/openab" \
  sh apps/cli/scripts/build-release.sh
version=$(sed -n 's/^version = "\([0-9.]*\)"$/\1/p' apps/cli/Cargo.toml | head -n 1)
release="$work/releases/$version"
mkdir "$work/agent"
(cd "$release" && sha256sum -c "ngertiin-agent-$platform.tar.gz.sha256")
cp "$release/ngertiin-agent-$platform.tar.gz" "$work/agent/agent.tar.gz"
(cd "$work/agent" && sha256sum agent.tar.gz > agent.tar.gz.sha256)
docker build --build-context agent="$work/agent" \
  --build-arg BASE_IMAGE="$base" --build-arg RUNTIME_PROVIDER="$provider" \
  --build-arg NGERTIIN_AGENT_VERSION="$version" \
  --build-arg RUNTIME_LABEL=Codex \
  --build-arg 'RUNTIME_LOGIN_COMMAND=node /opt/ngertiin-runtime/codex-login.mjs --install' \
  --build-arg RUNTIME_AUTH_FILE=/home/node/.codex/auth.json \
  --build-arg OPENAB_BUILD_SHA="$(git rev-parse HEAD:apps/runtime/openab)" \
  --build-arg RUNTIME_VERSION="$(bun -p 'require("./apps/runtime/package.json").version')" \
  --label "org.opencontainers.image.revision=$(git rev-parse HEAD)" \
  -t "$image" apps/runtime/image
