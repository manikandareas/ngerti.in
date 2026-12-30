// Only an explicit recipient in a candidate commit opts into this transfer.
// The runner receives public recipients. Only encrypted installers leave it.
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { archivePreview } from "./archive-preview";
import {
  recipient,
  runner,
  testRecipients,
  transferTool,
  verifiedCandidate,
} from "./preview-exchange";
import { root, run, tarProgram } from "./toolchain";
import { resourceDigests } from "./verify-package";

const { temp, sha } = runner();
const owner = recipient(
  execFileSync("git", ["log", "-1", "--format=%(trailers:key=Desktop-Recipient,valueonly)"], {
    cwd: root,
    encoding: "utf8",
  }),
);
const previous = process.argv.includes("--previous");
const revision = previous ? process.env.NGERTIIN_PREVIOUS_SHA : sha;
if (!revision) throw new Error("No reference revision.");
const stage = await mkdtemp(join(temp, "desktop-candidate-"));
try {
  const dir = previous ? join(temp, "reference-preview") : join(stage, "preview");
  if (previous) {
    // This reference predates the resource digests. Measure its own verified
    // build tree, keeping the downloaded package bytes unchanged.
    const checkout = join(root, ".dev/desktop-prior");
    const path = join(dir, "desktop-preview.json");
    const meta = JSON.parse(await readFile(path, "utf8"));
    meta.resources = await resourceDigests(
      join(checkout, "apps/web/dist-workspace"),
      join(checkout, ".dev/tauri-stage/local-runtime"),
    );
    await writeFile(path, `${JSON.stringify(meta, null, 2)}\n`);
  } else await archivePreview(dir);
  const { asset, sha256 } = await verifiedCandidate(dir, revision);
  const keys = [owner];
  if (process.env.NGERTIIN_FRESH_INSTALL === "1") keys.push(...(await testRecipients(temp)));
  const { age } = await transferTool(stage);
  const tar = join(stage, "candidate.tar");
  await run([tarProgram, "-cf", tar, asset, `${asset}.sha256`, "desktop-preview.json"], dir);
  await run(
    [age, ...keys.flatMap((k) => ["-r", k]), "-o", join(temp, "desktop-candidate.tar.age"), tar],
    stage,
  );
  console.log(`Sealed ${asset} with SHA-256 ${sha256}`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
