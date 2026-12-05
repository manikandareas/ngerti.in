import { join } from "node:path";
import { localRuntimeResource, prepareLocalRuntime } from "./local-runtime";
import { prepareRuntime } from "./prepare-runtime";
import { desktop, root, run } from "./toolchain";

export async function buildDesktop(bundle: boolean) {
  await run([process.execPath, "run", "build:web"], root);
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
            "app",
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
