import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { packagedApp } from "./install-package";
import { localRuntimeStage } from "./local-runtime";
import { platform } from "./target";
import { native, root, run } from "./toolchain";
import {
  fingerprint,
  installer,
  resourceDigests,
  verifyPackage,
  verifyPackagedAppCopy,
} from "./verify-package";

export async function archivePreview(directory: string) {
  await verifyPackage();
  const { version, identifier, productName } = await Bun.file(
    join(native, "tauri.conf.json"),
  ).json();
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const dirty = Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: root }).length);
  if (process.env.CI && dirty) throw new Error("A release requires a clean source checkout.");
  const output = resolve(directory);
  const target = platform();
  const asset =
    target === "linux-x64"
      ? `ngertiin_${version}_amd64.deb`
      : target === "win32-x64"
        ? `Ngertiin-${version}-windows-x64-setup.exe`
        : `Ngertiin-${version}-darwin-arm64-developer-preview.zip`;
  const archive = join(output, asset);
  await mkdir(output, { recursive: true });
  const staging = await mkdtemp(join(output, ".preview-"));
  const candidate = join(staging, asset);
  const extracted = join(staging, "extracted");
  try {
    if (target !== "darwin-arm64") {
      const original = await installer();
      await cp(original, candidate);
      if ((await fingerprint(original)) !== (await fingerprint(candidate)))
        throw new Error("Installer copy mismatch.");
    } else {
      await run([
        "/usr/bin/ditto",
        "-c",
        "-k",
        "--sequesterRsrc",
        "--keepParent",
        packagedApp,
        candidate,
      ]);
      await mkdir(extracted);
      await run(["/usr/bin/ditto", "-x", "-k", candidate, extracted]);
      const entries = (await readdir(extracted)).filter((entry) => entry !== "__MACOSX");
      if (entries.length !== 1 || entries[0] !== basename(packagedApp))
        throw new Error("Unexpected application entries in the developer preview.");
      await verifyPackagedAppCopy(packagedApp, join(extracted, basename(packagedApp)));
    }
    await rename(candidate, archive);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  const sha256 = await fingerprint(archive);
  const runtime = JSON.parse(await readFile(join(localRuntimeStage, "manifest.json"), "utf8"));
  await writeFile(join(output, `${asset}.sha256`), `${sha256}  ${asset}\n`);
  await writeFile(
    join(output, "desktop-preview.json"),
    `${JSON.stringify(
      {
        version,
        identifier,
        productName,
        commit,
        dirty,
        platform: target,
        compatibleServer: commit,
        developerPreview: true,
        notarized: false,
        asset,
        sha256,
        runtime,
        resources: await resourceDigests(join(root, "apps/web/dist-workspace"), localRuntimeStage),
        signing:
          target === "darwin-arm64" && process.env.NGERTIIN_BUILD_MAC_PREVIEW === "1"
            ? "ad-hoc"
            : "unsigned",
      },
      null,
      2,
    )}\n`,
  );
  console.log(`Verified developer preview archive: ${archive}`);
}

if (import.meta.main)
  await archivePreview(process.env.NGERTIIN_RELEASE_DIR ?? join(root, ".dev/release-preview"));
