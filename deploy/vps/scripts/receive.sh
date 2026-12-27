#!/usr/bin/env bash
# Forced command for the dedicated GitHub key. No interactive shell or forwarding.
set -euo pipefail
umask 077
cd "$HOME/ngertiin"
[[ ${SSH_ORIGINAL_COMMAND:-} =~ ^(stage|enabled)\ ([a-f0-9]{40})$ ]] || exit 64
mode=${BASH_REMATCH[1]}
rev=${BASH_REMATCH[2]}
read -r actor
read -r token
[[ $actor =~ ^[a-zA-Z0-9_-]+$ && -n $token ]]
images=()
for role in server web admin; do
  read -r image
  [[ $image == "ghcr.io/manikandareas/ngerti.in/vps-$role@sha256:"* && ${image##*:} =~ ^[0-9a-f]{64}$ ]] || exit 64
  images+=("$image")
done
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -rf -- "$DOCKER_CONFIG"' EXIT
echo "$token" | docker login ghcr.io -u "$actor" --password-stdin
unset token
for image in "${images[@]}"; do docker pull --quiet "$image"; done
if [[ $mode == stage ]]; then
  printf '%s\n' "$rev" "${images[@]}" > releases/staged
  echo "Images staged only at $rev"
  exit 0
fi
test -e releases/live
scripts/deploy.sh "$rev" "${images[@]}"
