#!/bin/bash
# Keep the reference, the measured copy and the disposable Rune build separate.
set -euo pipefail
cd "$(dirname "$0")/.."
source_app=${1:?Pass an absolute path to the rebuilt development Tauri app bundle}
[[ $# -le 2 && ( -z ${2-} || ${2-} == --matched-release ) ]] || {
  echo "Usage: bash scripts/mac-lab.sh /path/to/Development.app [--matched-release]" >&2
  exit 2
}
[[ $(uname -s) == Darwin && $source_app == /*.app && -d "$source_app" ]]
codesign --verify "$source_app"
[[ $(plutil -extract CFBundleIdentifier raw "$source_app/Contents/Info.plist") == in.ngertiin.desktop.development ]]
profile=debug
if [[ ${2-} == --matched-release ]]; then
  profile=release
  cargo build --locked --release --config scripts/benchmark/release.toml --target-dir target
else
  cargo build --locked --target-dir target
fi
build="$(pwd -P)/../../.dev/desktop-rune-build"
mkdir -p "$build"
stage=$(mktemp -d "$build/lab-XXXXXX")
mkdir -p "$stage/Rune Lab.app/Contents/"{MacOS,Resources}
cp "$source_app/Contents/Resources/app.icns" "$stage/Rune Lab.app/Contents/Resources/"
cp -R licenses "$stage/Rune Lab.app/Contents/Resources/"
cp scripts/Info.plist "$stage/Rune Lab.app/Contents/"
cp "target/$profile/ngertiin-desktop-rune" "$stage/Rune Lab.app/Contents/MacOS/"
ditto "$source_app" "$stage/Measured.app"
web="$stage/Measured.app/Contents/Resources/web"
if [[ $profile == debug ]]; then
  cp scripts/reference-metrics.js "$web/"
fi
bun --no-env-file -e '
  import {verifyLocalRuntime} from "../desktop/scripts/local-runtime"
  import {join} from "node:path"
  const [app,profile]=process.argv.slice(-2)
  await verifyLocalRuntime(join(app,"Contents/Resources/local-runtime"))
  const html=join(app,"Contents/Resources/web/index.html")
  const text=await Bun.file(html).text()
  const before=`<script src="/theme-init.js"></script>`
  if (text.split(before).length!==2 || text.includes("reference-metrics.js"))
    throw Error("Expected an uninstrumented workspace")
  if (profile==="debug")
    await Bun.write(html,text.replace(before,`<script src="/reference-metrics.js"></script>`+before))
' "$stage/Measured.app" "$profile"
cd "$stage"
codesign --force --sign - "Rune Lab.app"
codesign --verify "Rune Lab.app"
if [[ $profile == debug ]]; then
  codesign --force --sign - Measured.app
fi
codesign --verify Measured.app
shasum -a 256 'Rune Lab.app/Contents/MacOS/ngertiin-desktop-rune' Measured.app/Contents/MacOS/ngertiin-desktop Measured.app/Contents/Resources/{web/index.html,web/assets/index-*.js,local-runtime/openab} > SHA256SUMS
if [[ $profile == debug ]]; then
  shasum -a 256 Measured.app/Contents/Resources/web/reference-metrics.js >> SHA256SUMS
fi
shasum -a 256 -c SHA256SUMS
printf 'Test bundles in %s\nRune profile %s\n' "$stage" "$profile"
