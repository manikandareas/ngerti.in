#!/bin/bash
# Keep the reference, the measured copy and the disposable Rune build separate.
set -euo pipefail
cd "$(dirname "$0")/.."
source_app=${1:?Pass an absolute path to the rebuilt development Tauri app bundle}
[[ $(uname -s) == Darwin && $source_app == /*.app && -d "$source_app" ]]
codesign --verify "$source_app"
[[ $(plutil -extract CFBundleIdentifier raw "$source_app/Contents/Info.plist") == in.ngertiin.desktop.development ]]
cargo build --locked --target-dir target
build="$(pwd -P)/../../.dev/desktop-rune-build"
mkdir -p "$build"
stage=$(mktemp -d "$build/lab-XXXXXX")
mkdir -p "$stage/Rune Lab.app/Contents/"{MacOS,Resources}
cp "$source_app/Contents/Resources/app.icns" "$stage/Rune Lab.app/Contents/Resources/"
cp -R licenses "$stage/Rune Lab.app/Contents/Resources/"
cp scripts/Info.plist "$stage/Rune Lab.app/Contents/"
cp target/debug/ngertiin-desktop-rune "$stage/Rune Lab.app/Contents/MacOS/"
ditto "$source_app" "$stage/Measured.app"
web="$stage/Measured.app/Contents/Resources/web"
cp scripts/reference-metrics.js "$web/"
bun --no-env-file -e '
  import {verifyLocalRuntime} from "../desktop/scripts/local-runtime"
  import {join} from "node:path"
  const app=process.argv.at(-1)
  await verifyLocalRuntime(join(app,"Contents/Resources/local-runtime"))
  const html=join(app,"Contents/Resources/web/index.html")
  const text=await Bun.file(html).text()
  const before=`<script src="/theme-init.js"></script>`
  if (text.split(before).length!==2 || text.includes("reference-metrics.js"))
    throw Error("Expected an uninstrumented workspace")
  await Bun.write(html,text.replace(before,`<script src="/reference-metrics.js"></script>`+before))
' "$stage/Measured.app"
cd "$stage"
for app in "Rune Lab.app" Measured.app; do
  codesign --force --sign - "$app"
  codesign --verify "$app"
done
shasum -a 256 'Rune Lab.app/Contents/MacOS/ngertiin-desktop-rune' Measured.app/Contents/MacOS/ngertiin-desktop Measured.app/Contents/Resources/{web/index.html,web/reference-metrics.js,web/assets/index-*.js,local-runtime/openab} > SHA256SUMS
shasum -a 256 -c SHA256SUMS
printf 'Test bundles in %s\n' "$stage"
