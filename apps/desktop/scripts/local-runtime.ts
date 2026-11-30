import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  access,
  constants,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { native, root, run, toolchainEnv } from "./toolchain";

const platform = "darwin-arm64";
const nodeRelease = "v22.23.5";
const nodeArchiveHash = "e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d";
const desktopSource = join(root, "product/apps/desktop");
const staging = join(root, ".dev/tauri-stage");
export const localRuntimeStage = join(staging, "local-runtime");
export const localRuntimeResource = `${relative(native, localRuntimeStage)}/`;

// The same upstream assets prepared for local Electron and CLI hosts. Include
// Node because Tauri does not provide an Electron binary that can run as Node.
export async function prepareLocalRuntime() {
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new Error("Packaging the local runtime requires native macOS ARM64.");
  await mkdir(staging, { recursive: true });
  const temporary = await mkdtemp(join(staging, ".local-runtime-"));
  try {
    const nodeDistribution = `node-${nodeRelease}-${platform}`;
    const cachedArchive = join(staging, `${nodeDistribution}.tar.gz`);
    const cached = await Bun.file(cachedArchive).exists();
    const archive = cached ? cachedArchive : join(temporary, "node.tar.gz");
    if (!cached) {
      await run([
        "/usr/bin/curl",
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
        `https://nodejs.org/dist/${nodeRelease}/${nodeDistribution}.tar.gz`,
      ]);
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(archive)) hash.update(chunk);
    if (hash.digest("hex") !== nodeArchiveHash)
      throw new Error("The Node.js runtime archive checksum does not match its release.");
    if (!cached) await rename(archive, cachedArchive);
    await run([
      "/usr/bin/tar",
      "-xzf",
      cachedArchive,
      "-C",
      temporary,
      `${nodeDistribution}/bin/node`,
      `${nodeDistribution}/LICENSE`,
    ]);

    const node = join(temporary, nodeDistribution, "bin/node");
    await run(
      [node, "local-runtime/prepare.mjs", "--targets", platform, "--require"],
      desktopSource,
      { ...toolchainEnv, NGERTIIN_OPENAB_BINARY: undefined },
    );
    const prepared = join(temporary, "local-runtime");
    await cp(join(desktopSource, "build/local-runtime", platform), prepared, {
      recursive: true,
      verbatimSymlinks: true,
    });
    await run(
      [
        process.execPath,
        "build",
        "electron/main/local-runtime/cli-host.ts",
        "--target=node",
        "--format=esm",
        "--outdir",
        prepared,
        "--entry-naming",
        "host.mjs",
      ],
      desktopSource,
    );
    await run(
      [
        process.execPath,
        "build",
        "electron/main/local-session-reader.ts",
        "--target=node",
        "--format=esm",
        "--outfile",
        join(prepared, "local-session-reader.mjs"),
      ],
      desktopSource,
    );
    await run(
      [process.execPath, "build", "electron/main/local-setup-worker.ts", "--target=node", "--format=esm", "--outfile", join(prepared, "local-setup-worker.mjs")],
      desktopSource,
    );
    await cp(node, join(prepared, "node"));
    await cp(join(temporary, nodeDistribution, "LICENSE"), join(prepared, "node-LICENSE"));
    await cp(join(root, "product/apps/runtime/openab/LICENSE"), join(prepared, "openab-LICENSE"));
    await cp(join(root, "product/LICENSE"), join(prepared, "ngertiin-LICENSE"));
    await cp(join(root, "product/NOTICE"), join(prepared, "ngertiin-NOTICE"));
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
    const info = await stat(path);
    if (!info.isFile() || info.size === 0) throw new Error(`Invalid local runtime asset: ${name}`);
    if (executable) await access(path, constants.X_OK);
    return path;
  };
  const manifestPath = await file("manifest.json");
  const manifest: RuntimeManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.openab !== "openab" || !Object.keys(manifest.adapters ?? {}).length)
    throw new Error("The local runtime manifest must describe OpenAB and its adapters.");
  for (const program of ["node", "openab", "cua-permission", "mac-screen-host"])
    await file(program, true);
  for (const asset of [
    "host.mjs",
    "local-session-reader.mjs",
    "local-setup-worker.mjs",
    "runtime-guard.sh",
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
      adapter.entry.split("/").includes("..")
    )
      throw new Error(`Invalid local runtime adapter: ${provider}`);
    await file(join("adapters", provider, adapter.entry));
    await file(join("adapters", provider, "mcp-http-bridge.mjs"));
  }
}
