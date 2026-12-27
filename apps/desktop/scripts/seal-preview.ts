// Only an explicit recipient in a candidate commit opts into this transfer.
// The runner receives a public recipient. Only the encrypted file leaves it.
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { archivePreview } from "./archive-preview";
import { platform } from "./target";
import { root, run } from "./toolchain";
import { fingerprint } from "./verify-package";

const tools = {
  "win32-x64": [
    "windows-amd64.zip",
    "127128b0b996b289f83515cf623665c720260cbfbb3546fbf5954e5f50b7b45f",
  ],
  "darwin-arm64": [
    "darwin-arm64.tar.gz",
    "4df1e454ac5385da12332df159e74c1c834cd59aac80dc084d0dcac3a9ce4876",
  ],
  "linux-x64": [
    "linux-amd64.tar.gz",
    "63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd",
  ],
} as const;
const temp = process.env.RUNNER_TEMP;
if (
  !temp ||
  process.env.GITHUB_EVENT_NAME !== "push" ||
  process.env.GITHUB_REF !== "refs/heads/ngertiin-desktop"
)
  throw new Error("A private working-branch candidate is required.");
const recipient = execFileSync(
  "git",
  ["log", "-1", "--format=%(trailers:key=Desktop-Recipient,valueonly)"],
  { cwd: root, encoding: "utf8" },
).trim();
if (!/^age1[a-z0-9]{58}$/.test(recipient)) throw new Error("Missing or invalid age recipient.");
const stage = await mkdtemp(join(temp, "desktop-candidate-"));
try {
  const dir = join(stage, "preview");
  await archivePreview(dir);
  const [suffix, digest] = tools[platform()];
  const archive = join(stage, `age-v1.4.0-${suffix}`);
  await run(
    [
      "curl",
      "-fsSL",
      "--retry",
      "3",
      "-o",
      archive,
      `https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-${suffix}`,
    ],
    stage,
  );
  if ((await fingerprint(archive)) !== digest)
    throw new Error("The transfer tool checksum does not match.");
  await run(["tar", "-xf", archive], stage);
  const { asset, sha256 } = JSON.parse(await readFile(join(dir, "desktop-preview.json"), "utf8"));
  const tar = join(stage, "candidate.tar");
  await run(["tar", "-cf", tar, asset, `${asset}.sha256`, "desktop-preview.json"], dir);
  const age = join(stage, "age", process.platform === "win32" ? "age.exe" : "age");
  await run([age, "-r", recipient, "-o", join(temp, "desktop-candidate.tar.age"), tar], stage);
  console.log(`Sealed ${asset} with SHA-256 ${sha256}`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
