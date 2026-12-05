import { cp, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { bundleState } from "../../web/local-runtime/bundle-stamp.mjs";
import {
  buildLocalRuntimeHostScripts,
  localRuntimeStage,
  prepareLocalRuntime,
  verifyLocalRuntime,
} from "./local-runtime";
import { desktop, native, run } from "./toolchain";

/** Give the debug client its own macOS application identity without bundling a server. */
export async function developmentLaunchTarget() {
  const executable = join(native, "target/debug/ngertiin-desktop");
  if (process.platform !== "darwin") return executable;
  const bundle = join(native, "target/debug/Ngertiin Development.app");
  const contents = join(bundle, "Contents");
  await mkdir(join(contents, "MacOS"), { recursive: true });
  await mkdir(join(contents, "Resources"), { recursive: true });
  const target = join(contents, "MacOS/ngertiin-desktop");
  const temporary = `${target}.${crypto.randomUUID()}`;
  await cp(executable, temporary);
  await rename(temporary, target);
  await cp(join(desktop, "dist/app.icns"), join(contents, "Resources/app.icns"));
  const runtime = join(contents, "Resources/local-runtime");
  const stageValid =
    bundleState(localRuntimeStage) === "ready" &&
    (await verifyLocalRuntime(localRuntimeStage).then(
      () => true,
      () => false,
    ));
  if (!stageValid) await prepareLocalRuntime();
  const temporaryRuntime = `${runtime}.${crypto.randomUUID()}`;
  try {
    await cp(localRuntimeStage, temporaryRuntime, { recursive: true, verbatimSymlinks: true });
    await buildLocalRuntimeHostScripts(temporaryRuntime);
    await verifyLocalRuntime(temporaryRuntime);
    await rm(runtime, { recursive: true, force: true });
    await rename(temporaryRuntime, runtime);
  } finally {
    await rm(temporaryRuntime, { recursive: true, force: true });
  }
  await writeFile(
    join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>ngertiin-desktop</string>
<key>CFBundleIdentifier</key><string>in.ngertiin.desktop.development</string>
<key>CFBundleName</key><string>Ngertiin Development</string>
<key>CFBundleDisplayName</key><string>Ngertiin Development</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>0.2.0</string>
<key>CFBundleIconFile</key><string>app.icns</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSMicrophoneUsageDescription</key><string>Ngertiin uses the microphone when you dictate messages.</string>
</dict></plist>`,
  );
  await run(["/usr/bin/codesign", "--force", "--sign", "-", bundle]);
  return bundle;
}
