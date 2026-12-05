import { access, cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { generateIcons } from "./generate-icons";
import { desktop, root } from "./toolchain";

export async function prepareRuntime(webDist?: string) {
  if (webDist) await access(join(webDist, "index.html"));
  await mkdir(join(desktop, "dist"), { recursive: true });
  await generateIcons(desktop);
  const stage = join(root, ".dev/tauri-stage");
  await mkdir(stage, { recursive: true });
  await rm(join(stage, "runtime"), { recursive: true, force: true });
  await rm(join(desktop, "src-tauri/binaries"), { recursive: true, force: true });
  const web = join(stage, "web");
  if (webDist) {
    await rm(web, { recursive: true, force: true });
    await cp(webDist, web, { recursive: true });
  } else {
    await mkdir(web, { recursive: true });
  }
}

if (import.meta.main) await prepareRuntime();
