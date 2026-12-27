import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  access,
  constants,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
} from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { installProjectPrograms, projectAssets } from "./project-programs";
import { platform, targets, verifyExecutable } from "./target";
import { native, root, run, toolchainEnv } from "./toolchain";

const nodeRelease = "v22.23.5";

const desktopSource = join(root, "apps/web");
const staging = join(root, ".dev/tauri-stage");
export const localRuntimeStage = join(staging, "local-runtime");
export const localRuntimeResource = `${relative(native, localRuntimeStage).split(sep).join("/")}/`;

export async function buildLocalRuntimeHostScripts(directory: string) {
  await installProjectPrograms(directory);
  await cp(join(root, "NOTICE"), join(directory, "ngertiin-NOTICE"));
  await run(
    [
      process.execPath,
      "build",
      "host/main/local-runtime/cli-host.ts",
      "--target=node",
      "--format=esm",
      "--outdir",
      directory,
      "--entry-naming",
      "host.mjs",
    ],
    desktopSource,
  );
  for (const [entry, output] of [
    ["host/main/local-session-reader.ts", "local-session-reader.mjs"],
    ["local-runtime/projects/main.mjs", "project-host.mjs"],
    ["host/main/local-setup-worker.ts", "local-setup-worker.mjs"],
  ]) {
    await run(
      [
        process.execPath,
        "build",
        entry,
        "--target=node",
        "--format=esm",
        "--outfile",
        join(directory, output),
      ],
      desktopSource,
    );
  }
}

// The same upstream assets prepared for local Electron and CLI hosts. Include
// Node because Tauri does not provide an Electron binary that can run as Node.
export async function prepareLocalRuntime() {
  const os = platform();
  const target = targets[os];
  const windows = os === "win32-x64";
  await mkdir(staging, { recursive: true });
  const temporary = await mkdtemp(join(staging, ".local-runtime-"));
  try {
    const name = `node-${nodeRelease}-${target.archive}`;
    const nodeDistribution = name.replace(/\.(tar\.gz|zip)$/, "");
    const cachedArchive = join(staging, name);
    const cached = await Bun.file(cachedArchive).exists();
    const archive = cached ? cachedArchive : join(temporary, name);
    if (!cached) {
      await run([
        windows ? "curl.exe" : "/usr/bin/curl",
        "-fsSL",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--max-time",
        "120",
        "--max-filesize",
        "60000000",
        "--output",
        archive,
        `https://nodejs.org/dist/${nodeRelease}/${name}`,
      ]);
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(archive)) hash.update(chunk);
    if (hash.digest("hex") !== target.sha256)
      throw new Error("The Node.js runtime archive checksum does not match its release.");
    if (!cached) await rename(archive, cachedArchive);
    await run([
      windows ? "tar.exe" : "/usr/bin/tar",
      "-xf",
      cachedArchive,
      "-C",
      temporary,
      `${nodeDistribution}/${windows ? "node.exe" : "bin/node"}`,
      `${nodeDistribution}/LICENSE`,
    ]);

    const node = join(temporary, nodeDistribution, windows ? "node.exe" : "bin/node");
    await run([node, "local-runtime/prepare.mjs", "--targets", os, "--require"], desktopSource, {
      ...toolchainEnv,
      NGERTIIN_OPENAB_BINARY: undefined,
    });
    const prepared = join(temporary, "local-runtime");
    await cp(join(desktopSource, "build/local-runtime", os), prepared, {
      recursive: true,
      verbatimSymlinks: true,
    });
    await buildLocalRuntimeHostScripts(prepared);
    await cp(node, join(prepared, target.programs[0]));
    await cp(join(temporary, nodeDistribution, "LICENSE"), join(prepared, "node-LICENSE"));
    await cp(join(root, "apps/runtime/openab/LICENSE"), join(prepared, "openab-LICENSE"));
    await cp(join(root, "LICENSE"), join(prepared, "ngertiin-LICENSE"));
    await verifyLocalRuntime(prepared);
    await rm(localRuntimeStage, { recursive: true, force: true });
    await rename(prepared, localRuntimeStage);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

type RuntimeManifest = {
  openab?: unknown;
  adapters?: Record<string, { entry?: unknown; version?: unknown }>;
};

export async function verifyLocalRuntime(directory: string) {
  const base = await realpath(directory);
  const file = async (name: string, executable = false) => {
    const path = await realpath(join(base, name));
    const fromBase = relative(base, path);
    if (isAbsolute(fromBase) || fromBase === ".." || fromBase.startsWith(`..${sep}`))
      throw new Error(`A local runtime asset leaves its directory: ${name}`);
    const info = await lstat(join(base, name));
    if (!info.isFile() || info.size === 0) throw new Error(`Invalid local runtime asset: ${name}`);
    if (executable) await access(path, constants.X_OK);
    return path;
  };
  const manifestPath = await file("manifest.json");
  const manifest: RuntimeManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const os = platform();
  const { programs } = targets[os];
  if (
    manifest.openab !== programs[1] ||
    !["codex", "claude-code", "opencode", "pi", "muse-code"].every((id) => manifest.adapters?.[id])
  )
    throw new Error("The local runtime manifest must describe OpenAB and its adapters.");
  for (const program of programs) await verifyExecutable(await file(program, true), os);
  for (const asset of [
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
    await file(asset);
  for (const [provider, adapter] of Object.entries(manifest.adapters ?? {})) {
    if (
      !/^[a-z0-9-]+$/u.test(provider) ||
      typeof adapter?.entry !== "string" ||
      typeof adapter.version !== "string" ||
      !adapter.entry ||
      isAbsolute(adapter.entry) ||
      /[:\\]/.test(adapter.entry) ||
      adapter.entry.split("/").some((part) => !part || part === "." || part === "..")
    )
      throw new Error(`Invalid local runtime adapter: ${provider}`);
    await file(join("adapters", provider, adapter.entry));
    await file(join("adapters", provider, "mcp-http-bridge.mjs"));
  }
}
