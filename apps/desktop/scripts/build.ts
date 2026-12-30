import { join } from "node:path";
import { localRuntimeResource, prepareLocalRuntime } from "./local-runtime";
import { prepareRuntime } from "./prepare-runtime";
import { desktop, root, run, toolchainEnv } from "./toolchain";

export async function buildDesktop(bundle: boolean) {
  // The root .env sets NODE_ENV=development, which would bundle React's development build.
  await run([process.execPath, "run", "build:web"], root, {
    ...toolchainEnv,
    NODE_ENV: "production",
  });
  if (bundle) await prepareLocalRuntime();
  await prepareRuntime(join(root, "apps/web/dist-workspace"));
  await run(
    [
      process.execPath,
      join(desktop, "node_modules/@tauri-apps/cli/tauri.js"),
      "build",
      ...(bundle
        ? [
            "--bundles",
            process.platform === "win32" ? "nsis" : process.platform === "linux" ? "deb" : "app",
            "--config",
            JSON.stringify({ bundle: { resources: { [localRuntimeResource]: "local-runtime/" } } }),
          ]
        : ["--no-bundle"]),
      "--",
      "--locked",
    ],
    desktop,
  );
}
if (import.meta.main) await buildDesktop(false);
