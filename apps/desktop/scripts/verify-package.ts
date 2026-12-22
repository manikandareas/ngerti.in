import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, open, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { localRuntimeStage, verifyLocalRuntime } from "./local-runtime";
import { isWorkspaceRenderer } from "./renderer-identity";
import { native, root } from "./toolchain";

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

export async function verifyPackage(
  bundle = join(native, "target/release/bundle/macos/Ngertiin.app/Contents"),
  webDist = join(root, "apps/web/dist-workspace"),
  runtimeDist = localRuntimeStage,
) {
  const web = join(bundle, "Resources/web");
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
  const resources = await readdir(join(bundle, "Resources"));
  const binaries = await readdir(join(bundle, "MacOS"));
  if (resources.includes("runtime") || binaries.includes("bun"))
    throw new Error(
      "The client bundle contains a retired backend runtime. Clean the bundle and rebuild.",
    );
  const executable = join(bundle, "MacOS/ngertiin-desktop");
  const executableInfo = await lstat(executable);
  if (!executableInfo.isFile() || executableInfo.size === 0)
    throw new Error("The packaged desktop executable is missing or invalid.");
  await access(executable, constants.X_OK);
  const runtime = join(bundle, "Resources/local-runtime");
  await verifyLocalRuntime(runtime);
  await compareResourceTree(runtimeDist, runtime, "local runtime");
  console.log("Packaged account client contains the workspace renderer and OpenAB local runtime.");
}
if (import.meta.main) await verifyPackage();
