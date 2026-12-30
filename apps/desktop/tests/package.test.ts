import { expect, test } from "bun:test";
import { chmod, cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyLocalRuntime } from "../scripts/local-runtime";
import { projectAssets } from "../scripts/project-programs";
import { platform, targets } from "../scripts/target";
import { verifyPackage } from "../scripts/verify-package";

async function runtimeFixture(directory: string) {
  const { programs } = targets[platform()];
  const providers = ["codex", "claude-code", "opencode", "pi", "muse-code"];
  await mkdir(directory, { recursive: true });
  const manifest = {
    openab: programs[1],
    adapters: Object.fromEntries(
      providers.map((id) => [id, { entry: "index.mjs", version: "test" }]),
    ),
  };
  await writeFile(join(directory, "manifest.json"), JSON.stringify(manifest));
  const header = Buffer.alloc(96);
  switch (platform()) {
    case "linux-x64":
      header.set([127, 69, 76, 70, 2, 1]);
      header.writeUInt16LE(62, 18);
      break;
    case "darwin-arm64":
      header.writeUInt32LE(0xfeedfacf);
      header.writeUInt32LE(0x100000c, 4);
      break;
    case "win32-x64":
      header.write("MZ");
      header.writeUInt32LE(64, 60);
      header.write("PE", 64);
      header.writeUInt16LE(0x8664, 68);
      header.writeUInt16LE(0x20b, 88);
      break;
  }
  for (const name of programs) await writeFile(join(directory, name), header, { mode: 0o755 });
  for (const name of [
    "host.mjs",
    ...projectAssets,
    "local-session-reader.mjs",
    "local-setup-worker.mjs",
    "runtime-guard.sh",
    "attachment-job.mjs",
    "session-home-reclaim-job.mjs",
    "panel-job.mjs",
    "desktop-session.mjs",
    "claude-login.mjs",
    "claude-usage-probe.mjs",
    "codex-login.mjs",
    "opencode-login.mjs",
    "pi-login.mjs",
    "node-LICENSE",
    "openab-LICENSE",
    "ngertiin-LICENSE",
    "ngertiin-NOTICE",
  ])
    await writeFile(join(directory, name), "runtime fixture");
  for (const id of providers) {
    const adapter = join(directory, "adapters", id);
    await mkdir(adapter, { recursive: true });
    await writeFile(join(adapter, "index.mjs"), "export {}");
    await writeFile(join(adapter, "mcp-http-bridge.mjs"), "export {}");
  }
}

test("Tauri packaging checks the current renderer and local runtime host", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "ngertiin-package-"));
  const bundle = join(temporary, "Contents");
  const staged = join(bundle, "Resources/web");
  const expected = join(temporary, "dist-workspace");
  const runtimeDist = join(temporary, "local-runtime");
  const runtime = join(bundle, "Resources/local-runtime");
  try {
    await mkdir(staged, { recursive: true });
    await mkdir(join(bundle, "MacOS"));
    await writeFile(join(bundle, "MacOS/ngertiin-desktop"), "desktop fixture", { mode: 0o755 });
    await mkdir(expected);
    await runtimeFixture(runtimeDist);
    const entry =
      '<meta name="ngertiin-workspace-renderer" content="ngertiin"><script src="/theme-init.js"></script>';
    await writeFile(join(expected, "index.html"), entry);
    await writeFile(join(staged, "index.html"), "legacy renderer");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow(
      "current workspace renderer",
    );

    await writeFile(join(expected, "index.html"), "legacy renderer");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow(
      "adopted workspace renderer",
    );
    await writeFile(join(expected, "index.html"), entry);

    await writeFile(join(staged, "index.html"), entry);
    await writeFile(join(expected, "theme-init.js"), "const theme = 'light';");
    await writeFile(join(staged, "theme-init.js"), "const theme = 'dark';");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow("asset differs");

    await writeFile(join(staged, "theme-init.js"), "const theme = 'light';");
    await mkdir(join(expected, "assets"));
    await mkdir(join(staged, "assets"));
    await writeFile(join(expected, "assets/lazy-panel.js"), "export const panel = 1;");
    await writeFile(join(staged, "assets/lazy-panel.js"), "export const panel = 2;");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow(
      "assets/lazy-panel.js",
    );
    await cp(join(expected, "assets/lazy-panel.js"), join(staged, "assets/lazy-panel.js"));
    await writeFile(join(staged, "assets/obsolete.js"), "stale");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow(
      "Unexpected bundled renderer asset",
    );
    await rm(join(staged, "assets/obsolete.js"));
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow();
    await writeFile(join(runtimeDist, "keyring.darwin-arm64-fixture.node"), "native addon fixture");
    await cp(runtimeDist, runtime, { recursive: true });
    await expect(verifyPackage(bundle, expected, runtimeDist)).resolves.toBeUndefined();
    await writeFile(join(expected, "gallery-chat.html"), "development preview");
    await cp(join(expected, "gallery-chat.html"), join(staged, "gallery-chat.html"));
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow(
      "Development-only HTML entry",
    );
    await rm(join(expected, "gallery-chat.html"));
    await rm(join(staged, "gallery-chat.html"));
    for (const directory of [expected, staged])
      await writeFile(join(directory, "assets/dev.js"), "(0,r.jsxDEV)(`div`,{})");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow("development build");
    for (const directory of [expected, staged]) await rm(join(directory, "assets/dev.js"));
    await writeFile(join(runtime, "local-setup-worker.mjs"), "stale setup worker");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow(
      "local-setup-worker.mjs",
    );
    await cp(join(runtimeDist, "local-setup-worker.mjs"), join(runtime, "local-setup-worker.mjs"));
    await writeFile(join(runtime, "adapters/codex/index.mjs"), "different adapter");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow(
      "adapters/codex/index.mjs",
    );
    await cp(
      join(runtimeDist, "adapters/codex/index.mjs"),
      join(runtime, "adapters/codex/index.mjs"),
    );
    await writeFile(join(runtime, "keyring.darwin-arm64-fixture.node"), "");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow("runtime addon");
    await writeFile(join(runtime, "keyring.darwin-arm64-fixture.node"), "native addon fixture");
    await writeFile(join(runtime, "local-session-reader.mjs"), "different session reader");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow(
      "local-session-reader.mjs",
    );
    await cp(
      join(runtimeDist, "local-session-reader.mjs"),
      join(runtime, "local-session-reader.mjs"),
    );
    await writeFile(join(runtime, "host.mjs"), "different runtime");
    await expect(verifyPackage(bundle, expected, runtimeDist)).rejects.toThrow("host.mjs");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test("the bundled runtime requires executable binaries and keeps adapters within its resources", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "ngertiin-runtime-"));
  const runtime = join(temporary, "local-runtime");
  try {
    await runtimeFixture(runtime);
    await expect(verifyLocalRuntime(runtime)).resolves.toBeUndefined();
    const program = join(runtime, targets[platform()].programs[1]);
    const valid = await Bun.file(program).arrayBuffer();
    await writeFile(program, "incorrect architecture");
    await expect(verifyLocalRuntime(runtime)).rejects.toThrow("architecture");
    await writeFile(program, new Uint8Array(valid));
    if (process.platform === "win32") {
      await rm(join(runtime, "panel-job.mjs"));
      await expect(verifyLocalRuntime(runtime)).rejects.toThrow("panel-job.mjs");
      return;
    }
    await chmod(join(runtime, "openab"), 0o644);
    await expect(verifyLocalRuntime(runtime)).rejects.toThrow("permission denied");
    await chmod(join(runtime, "openab"), 0o755);
    const entry = join(runtime, "adapters/codex/index.mjs");
    const outside = join(temporary, "outside.mjs");
    await writeFile(outside, "export {}");
    await rm(entry);
    await symlink(outside, entry);
    await expect(verifyLocalRuntime(runtime)).rejects.toThrow("leaves its directory");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
