#!/bin/sh
set -eu
product=$(CDPATH= cd -- "$(dirname "$0")/../../.." && pwd)
cli="$product/apps/cli"
desktop="$product/apps/desktop"
runtime="$product/apps/runtime/openab"
version=$(sed -n 's/^version = "\([0-9.]*\)"$/\1/p' "$cli/Cargo.toml" | head -n 1)
release_dir=${NGERTIIN_CLI_RELEASE_DIR:?Set NGERTIIN_CLI_RELEASE_DIR}
mkdir -p "$release_dir/$version"
release_dir=$(CDPATH= cd -- "$release_dir/$version" && pwd)
target=$(rustc -vV | sed -n 's/^host: //p')
case "$target" in
  aarch64-apple-darwin) platform=darwin-arm64 ;;
  x86_64-apple-darwin) platform=darwin-x64 ;;
  x86_64-unknown-linux-gnu|x86_64-unknown-linux-musl) platform=linux-x64 ;;
  aarch64-unknown-linux-gnu|aarch64-unknown-linux-musl) platform=linux-arm64 ;;
  *) echo "Unsupported release target: $target" >&2; exit 1 ;;
esac
jobs=${CARGO_BUILD_JOBS:-1}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cli_target=${NGERTIIN_CLI_BUILD_DIR:-"$cli/target"}
cargo build --manifest-path "$cli/Cargo.toml" --locked --release --target "$target" --target-dir "$cli_target" --jobs "$jobs"
cp "$cli_target/$target/release/ngertiin" "$work/ngertiin"
cp "$product/LICENSE" "$work/LICENSE"
cp "$product/NOTICE" "$work/NOTICE"
tar -czf "$release_dir/ngertiin-$target.tar.gz" -C "$work" ngertiin LICENSE NOTICE
bundle=${NGERTIIN_RUNTIME_BUNDLE_DIR:-}
if [ -z "$bundle" ]; then
  openab=${NGERTIIN_OPENAB_BINARY:-}
  if [ -z "$openab" ]; then
    runtime_target=${NGERTIIN_RUNTIME_BUILD_DIR:-"$runtime/target"}
    cargo build --manifest-path "$runtime/Cargo.toml" --locked --release --no-default-features --features acp --target "$target" --target-dir "$runtime_target" --jobs "$jobs"
    openab="$runtime_target/$target/release/openab"
  fi
  (cd "$desktop" && node local-runtime/prepare.mjs --targets "$platform" --openab "$openab" --require)
  bundle="$desktop/build/local-runtime/$platform"
  bun build "$desktop/electron/main/local-runtime/cli-host.ts" --target=node --format=esm --outdir "$bundle" --entry-naming host.mjs
fi
test -x "$bundle/openab"
test -f "$bundle/host.mjs"
test -f "$bundle/manifest.json"
mkdir "$work/runtime"
cp -Rp "$bundle/." "$work/runtime/"
cp "$runtime/LICENSE" "$work/runtime/openab-LICENSE"
cp "$product/LICENSE" "$work/runtime/ngertiin-LICENSE"
cp "$product/NOTICE" "$work/runtime/ngertiin-NOTICE"
tar -czf "$release_dir/ngertiin-agent-$platform.tar.gz" -C "$work/runtime" .
for asset in "ngertiin-$target.tar.gz" "ngertiin-agent-$platform.tar.gz"; do
  (cd "$release_dir" && if command -v sha256sum >/dev/null 2>&1; then sha256sum "$asset"; else shasum -a 256 "$asset"; fi > "$asset.sha256")
done
printf 'Prepared Ngertiin %s artifacts for %s in %s\n' "$version" "$target" "$release_dir"
