import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, mkdtemp, open, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { localRuntimeStage, verifyLocalRuntime } from "./local-runtime";
import { isWorkspaceRenderer } from "./renderer-identity";
import { platform, verifyExecutable } from "./target";
import { native, root, run } from "./toolchain";

export async function fingerprint(path: string) {
  const hash = createHash("sha256");
  const file = await open(path, "r");
  const buffer = Buffer.allocUnsafe(64 * 1024);
  try {
    for (;;) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    await file.close();
  }
  return hash.digest("hex");
}

async function sameFile(original: string, copy: string, checkMode = false) {
  const expected = await lstat(original);
  const bundled = await lstat(copy).catch(() => null);
  return Boolean(
    expected.isFile() &&
      bundled?.isFile() &&
      expected.size === bundled.size &&
      (!checkMode || (expected.mode & 0o111) === (bundled.mode & 0o111)) &&
      (await fingerprint(original)) === (await fingerprint(copy)),
  );
}

/** Compare all generated assets, not only files linked directly from index.html. */
async function compareResourceTree(
  original: string,
  copy: string,
  kind: string,
  prefix = "",
  checkMode = false,
) {
  const expected = await readdir(original, { withFileTypes: true });
  const actual = await readdir(copy, { withFileTypes: true });
  const actualByName = new Map(actual.map((entry) => [entry.name, entry]));
  for (const entry of expected) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const candidate = actualByName.get(entry.name);
    actualByName.delete(entry.name);
    if (entry.isDirectory() && candidate?.isDirectory()) {
      await compareResourceTree(
        join(original, entry.name),
        join(copy, entry.name),
        kind,
        relative,
        checkMode,
      );
    } else if (
      !entry.isFile() ||
      !candidate?.isFile() ||
      !(await sameFile(join(original, entry.name), join(copy, entry.name), checkMode))
    ) {
      const asset =
        kind === "local runtime" && entry.name.endsWith(".node")
          ? "runtime addon"
          : `${kind} asset`;
      throw new Error(`The bundled ${asset} differs: ${relative}`);
    }
  }
  if (actualByName.size) {
    const extra = [...actualByName.keys()][0];
    throw new Error(`Unexpected bundled ${kind} asset: ${prefix ? `${prefix}/` : ""}${extra}`);
  }
}

/** A build that inherited NODE_ENV=development ships React's development runtime and local paths. */
async function rejectDevelopmentBuild(directory: string) {
  for (const entry of await readdir(directory, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".js")) continue;
    const source = await readFile(join(entry.parentPath, entry.name), "utf8");
    if (/\bjsxDEV\)?\(/.test(source) || source.includes(join(root, "apps/web/src")))
      throw new Error(`The renderer is a development build: ${entry.name}`);
  }
}

/** The install candidate must also contain the exact native executable and bundle metadata. */
export async function verifyPackagedAppCopy(source: string, destination: string) {
  await compareResourceTree(source, destination, "application", "", true);
}

export const bundleRoot = join(native, "target/release/bundle");
export async function installer() {
  const windows = process.platform === "win32";
  const dir = join(bundleRoot, windows ? "nsis" : "deb");
  const { version } = await Bun.file(join(native, "tauri.conf.json")).json();
  const files = (await readdir(dir)).filter(
    (file) => file.endsWith(windows ? "-setup.exe" : "_amd64.deb") && file.includes(`_${version}_`),
  );
  if (files.length !== 1) throw new Error("Expected one installer for this build.");
  return join(dir, files[0]);
}

// A second, clean runner has no build tree. Hash sorted relative names and
// file contents on the builder and compare the installed assets there.
async function treeDigest(directory: string) {
  const hash = createHash("sha256");
  async function visit(base: string, path: string) {
    const entries = await readdir(base, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name === b.name ? 0 : 1));
    for (const entry of entries) {
      const nested = join(base, entry.name);
      const key = path + entry.name;
      if (entry.isDirectory()) {
        hash.update(JSON.stringify([key, "directory"]));
        await visit(nested, `${key}/`);
      } else {
        if (!entry.isFile()) throw new Error("Unexpected link in packaged resources.");
        hash.update(JSON.stringify([key, await fingerprint(nested)]));
      }
    }
  }
  await visit(directory, "");
  return hash.digest("hex");
}

export async function resourceDigests(web: string, runtime: string) {
  return { renderer: await treeDigest(web), localRuntime: await treeDigest(runtime) };
}
export type ResourceDigests = Awaited<ReturnType<typeof resourceDigests>>;

export async function verifyInstalled(directory: string, expected?: ResourceDigests) {
  const os = platform();
  const executable = join(
    directory,
    os === "linux-x64"
      ? "usr/bin/ngertiin-desktop"
      : os === "win32-x64"
        ? "ngertiin-desktop.exe"
        : "Contents/MacOS/ngertiin-desktop",
  );
  const resources = join(
    directory,
    os === "linux-x64" ? "usr/lib/Ngertiin" : os === "win32-x64" ? "." : "Contents/Resources",
  );
  await verifyExecutable(executable, os);
  if (expected) {
    const web = join(resources, "web");
    const runtime = join(resources, "local-runtime");
    const installed = await resourceDigests(web, runtime);
    if (
      installed.renderer !== expected.renderer ||
      installed.localRuntime !== expected.localRuntime
    )
      throw new Error("The installed assets differ from the clean build.");
    await verifyLocalRuntime(runtime);
    if (!isWorkspaceRenderer(await readFile(join(web, "index.html"), "utf8")))
      throw new Error("The installed workspace is invalid.");
    await access(executable, constants.X_OK);
    console.log("Installed renderer and runtime digests match the builder.");
  } else await verifyResources(resources, executable);
  return executable;
}

export async function verifyPackage(bundle?: string, webDist?: string, runtimeDist?: string) {
  if (bundle)
    return verifyResources(
      join(bundle, "Resources"),
      join(bundle, "MacOS/ngertiin-desktop"),
      webDist,
      runtimeDist,
    );
  if (process.platform === "darwin") {
    await verifyInstalled(join(bundleRoot, "macos/Ngertiin.app"));
    return;
  }
  const source = await installer();
  if (process.platform === "win32") {
    // Validate staged resources before starting the interactive NSIS installer.
    // The installed copy is checked independently after installation.
    await verifyInstalled(join(native, "target/release"));
    return;
  }
  const temporary = await mkdtemp(join(tmpdir(), "Ngertiin package "));
  try {
    await run(["dpkg-deb", "--extract", source, temporary]);
    await verifyInstalled(temporary);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function verifyResources(
  directory: string,
  executable: string,
  webDist = join(root, "apps/web/dist-workspace"),
  runtimeDist = localRuntimeStage,
) {
  const web = join(directory, "web");
  if (!(await sameFile(join(webDist, "index.html"), join(web, "index.html"))))
    throw new Error("The bundle does not contain the current workspace renderer.");
  if (!isWorkspaceRenderer(await readFile(join(web, "index.html"), "utf8")))
    throw new Error("The bundle does not contain the adopted workspace renderer.");
  for (const name of await readdir(web)) {
    if (name.endsWith(".html") && name !== "index.html")
      throw new Error(`Development-only HTML entry in the desktop package: ${name}`);
  }
  await compareResourceTree(webDist, web, "renderer");
  await rejectDevelopmentBuild(web);
  const resources = await readdir(directory);
  const binaries = dirname(executable) === "/usr/bin" ? [] : await readdir(dirname(executable));
  if (resources.includes("runtime") || binaries.some((name) => /^bun(\.exe)?$/i.test(name)))
    throw new Error(
      "The client bundle contains a retired backend runtime. Clean the bundle and rebuild.",
    );
  const executableInfo = await lstat(executable);
  if (!executableInfo.isFile() || executableInfo.size === 0)
    throw new Error("The packaged desktop executable is missing or invalid.");
  await access(executable, constants.X_OK);
  const runtime = join(directory, "local-runtime");
  await verifyLocalRuntime(runtime);
  await compareResourceTree(runtimeDist, runtime, "local runtime");
  console.log("Packaged account client contains the workspace renderer and OpenAB local runtime.");
}
if (import.meta.main) await verifyPackage();
