#!/usr/bin/env bash
set -euo pipefail
# Reuse the exact digest when an unrelated directory changed.
registry="ghcr.io/${GITHUB_REPOSITORY,,}/vps"
build() {
  local service=$1
  shift
  local file="deploy/vps/docker/$service.Dockerfile" key image digest
  local args=()
  if [[ $service == admin ]]; then args+=(--build-arg "SERVER_IMAGE=$SERVER_IMAGE"); fi
  key=$({ git ls-tree -r HEAD -- .dockerignore .bun-version "$file" "$@"; echo "${args[*]}"; } | sha256sum | cut -d' ' -f1)
  image="$registry-$service"
  if ! docker pull "$image:inputs-$key"; then
    docker build -f "$(realpath "$file")" "${args[@]}" --label "org.opencontainers.image.revision=$GITHUB_SHA" \
      --label "org.opencontainers.image.source=https://github.com/$GITHUB_REPOSITORY" \
      -t "$image:$GITHUB_SHA" -t "$image:inputs-$key" .
    docker push "$image:$GITHUB_SHA"
    docker push "$image:inputs-$key"
  fi
  digest=$(docker image inspect "$image:inputs-$key" --format '{{index .RepoDigests 0}}')
  [[ $digest == "$image@sha256:"* ]]
  printf '%s=%s\n' "$service" "$digest" >> "$GITHUB_OUTPUT"
  if [[ $service == server ]]; then SERVER_IMAGE=$digest; fi
}
build server apps/server apps/cli/install.sh packages/pixel-avatar
build web deploy/compose/Web.Dockerfile deploy/compose/Caddyfile apps/web packages/design-tokens packages/pixel-avatar
build admin deploy/vps/docker/admin.sh apps/admin apps/web/public/favicon.svg apps/web/src/styles/transitions-root.css packages/design-tokens
