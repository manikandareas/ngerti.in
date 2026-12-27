// Only a trusted push may transfer a preview. Each install runner keeps its
// temporary identity in RUNNER_TEMP. The builder sees public recipients only.
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { platform } from "./target";
import { run, tarProgram } from "./toolchain";
import { fingerprint, type ResourceDigests } from "./verify-package";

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
const receivers = {
  "win32-x64": ["windows-2025"],
  "darwin-arm64": ["macos-15"],
  "linux-x64": ["ubuntu-24.04", "ubuntu-26.04"],
};

export function runner() {
  const { RUNNER_TEMP: temp, GITHUB_SHA: sha, GITHUB_RUN_ATTEMPT: attempt } = process.env;
  if (
    !temp ||
    !sha ||
    !/^[a-f0-9]{40}$/.test(sha) ||
    !attempt ||
    !/^\d+$/.test(attempt) ||
    process.env.GITHUB_EVENT_NAME !== "push" ||
    process.env.GITHUB_REPOSITORY !== "manikandareas/ngerti.in" ||
    process.env.GITHUB_REF !== "refs/heads/ngertiin-desktop" ||
    process.env.RUNNER_ENVIRONMENT !== "github-hosted"
  )
    throw new Error("A hosted working-branch candidate is required.");
  return { temp, sha, attempt };
}

export async function transferTool(stage: string) {
  const [suffix, digest] = tools[platform()];
  const archive = join(stage, `age-v1.4.0-${suffix}`);
  await run(
    [
      process.platform === "win32" ? "curl.exe" : "curl",
      "-fsSL",
      "--proto",
      "=https",
      "--proto-redir",
      "=https",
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
  await run([tarProgram, "-xf", archive], stage);
  const executable = (name: string) =>
    join(stage, "age", process.platform === "win32" ? `${name}.exe` : name);
  return { age: executable("age"), keygen: executable("age-keygen") };
}

export function recipient(value: string) {
  const key = value.trim();
  if (!/^age1[a-z0-9]{58}$/.test(key)) throw new Error("Missing or invalid age recipient.");
  return key;
}

export async function testRecipients(temp: string) {
  return Promise.all(
    receivers[platform()].map(async (os) =>
      recipient(await readFile(join(temp, "preview-recipients", `${os}.pub`), "utf8")),
    ),
  );
}

type Preview = {
  asset: string;
  sha256: string;
  platform: string;
  version: string;
  commit: string;
  dirty: boolean;
  compatibleServer: string;
  resources: ResourceDigests;
};

export async function verifiedCandidate(dir: string, commit: string) {
  const meta = JSON.parse(await readFile(join(dir, "desktop-preview.json"), "utf8")) as Preview;
  const version = meta.version;
  const expected = {
    "linux-x64": `ngertiin_${version}_amd64.deb`,
    "win32-x64": `Ngertiin-${version}-windows-x64-setup.exe`,
    "darwin-arm64": `Ngertiin-${version}-darwin-arm64-developer-preview.zip`,
  }[platform()];
  if (
    !/^[a-f0-9]{40}$/.test(commit) ||
    meta.dirty !== false ||
    meta.commit !== commit ||
    meta.compatibleServer !== commit ||
    meta.platform !== platform() ||
    !/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i.test(version) ||
    meta.asset !== expected ||
    ![meta.resources?.renderer, meta.resources?.localRuntime, meta.sha256].every((s) =>
      /^[a-f0-9]{64}$/.test(s),
    )
  )
    throw new Error("Unrecognized candidate metadata.");
  const file = join(dir, expected);
  if (
    (await fingerprint(file)) !== meta.sha256 ||
    (await readFile(`${file}.sha256`, "utf8")).trim() !== `${meta.sha256}  ${expected}`
  )
    throw new Error("The candidate checksum does not match.");
  return { ...meta, file };
}

async function waitForBuilds() {
  const { attempt } = runner();
  const { GITHUB_RUN_ID: id, GH_TOKEN: token, NGERTIIN_BUILD_OS: os } = process.env;
  if (!token || !id || !/^\d+$/.test(id) || os !== receivers[platform()][0])
    throw new Error("Invalid test job.");
  const expected = ["current", "previous"].map((version) => `desktop-${version}-${os}-${attempt}`);
  const jobs = [`Desktop (${os})`, `Reference desktop (${os})`];
  const status = async (resource: "artifacts" | "jobs") => {
    const url = `https://api.github.com/repos/manikandareas/ngerti.in/actions/runs/${id}/${resource}?per_page=100`;
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (response?.ok)
      return response.json() as Promise<{
        artifacts?: { name: string }[];
        jobs?: { name: string; conclusion: string | null; run_attempt: number }[];
      }>;
    if (response && response.status < 500 && response.status !== 429) {
      throw new Error(`Could not list this run's ${resource} (${response.status}).`);
    }
  };
  const failed = new Set<string>();
  for (let i = 0; i < 120; i++) {
    const artifacts = (await status("artifacts"))?.artifacts;
    if (artifacts) {
      const missing = jobs.filter((_, index) => !artifacts.some((x) => x.name === expected[index]));
      if (missing.length === 0) return;
      const builders = (await status("jobs"))?.jobs ?? [];
      for (const job of builders) {
        if (!missing.includes(job.name) || String(job.run_attempt) !== attempt || !job.conclusion)
          continue;
        // Allow time for a finished builder's upload to appear in the listing.
        if (failed.has(job.name))
          throw new Error(
            `${job.name} finished (${job.conclusion}) without the encrypted package.`,
          );
        failed.add(job.name);
      }
    }
    if (i % 10 === 0) console.log("Waiting for the two encrypted packages.");
    await Bun.sleep(40_000);
  }
  throw new Error("The native builders did not deliver both encrypted candidates in time.");
}

if (import.meta.main) {
  const { temp, sha } = runner();
  const receiver = process.env.NGERTIIN_TEST_OS;
  if (!receiver || !receivers[platform()].includes(receiver))
    throw new Error("Wrong installer test target.");
  const identity = join(temp, "install-test.identity");
  const step = process.argv[2];
  if (step === "wait") await waitForBuilds();
  else {
    const stage = await mkdtemp(join(temp, "install-test-"));
    try {
      const { age, keygen } = await transferTool(stage);
      if (step === "prepare") {
        await run([keygen, "-pq=false", "-o", identity], stage);
        await run([keygen, "-y", "-o", join(temp, `${receiver}.pub`), identity], stage);
      } else if (step === "open") {
        for (const [name, revision] of [
          ["current", sha],
          ["previous", process.env.NGERTIIN_PREVIOUS_SHA],
        ] as const) {
          if (!revision) throw new Error("Missing reference revision.");
          const archive = join(stage, `${name}.tar`);
          const encrypted = join(temp, `sealed-${name}`, "desktop-candidate.tar.age");
          await run([age, "-d", "-i", identity, "-o", archive, encrypted], stage);
          const dir = join(temp, `preview-${name}`);
          await mkdir(dir);
          await run([tarProgram, "-xf", archive], dir);
          const meta = await verifiedCandidate(dir, revision);
          console.log(
            `Verified ${name} candidate ${meta.asset} at ${meta.commit} with SHA-256 ${meta.sha256}`,
          );
        }
      } else throw new Error("Unsupported transfer operation.");
    } finally {
      if (step === "open") await rm(identity, { force: true });
      await rm(stage, { recursive: true, force: true });
    }
  }
}
