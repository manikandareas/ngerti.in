// Test dependencies for hosted runners only. Nothing here enters the installer.
// Run npm in the disposable profile and allow only the two pinned native binary
// selectors. Third-party install hooks and repo credentials are unnecessary.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, realpathSync } from "node:fs";
import { chmod, rename } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { pipeline } from "node:stream/promises";

const windows = process.platform === "win32";
const versions = {
  "claude-code": "2.1.322",
  codex: "0.167.0",
  opencode: "1.18.35",
  pi: "1.8.0",
};
const manifests = [
  `@anthropic-ai/claude-code@${versions["claude-code"]}`,
  `@openai/codex@${versions.codex}`,
  `opencode-ai@${versions.opencode}`,
  `@earendil-works/pi-coding-agent@${versions.pi}`,
];

export function expectedVersion(provider, actual) {
  return provider === "muse-code" ? /^\d+\.\d+\.\d+$/.test(actual) : actual === versions[provider];
}

function npm(env) {
  for (const bin of env.PATH.split(delimiter)) {
    if (!bin) continue;
    const file = join(bin, windows ? "node_modules/npm/bin/npm-cli.js" : "npm");
    if (!existsSync(file)) continue;
    const entry = realpathSync(file);
    if (entry.endsWith("npm-cli.js")) return entry;
  }
  throw Error("Install npm on the provider test runner.");
}

export function installNpm(prefix, env) {
  const run = (cwd, args) =>
    execFileSync(process.execPath, args, {
      env,
      cwd,
      stdio: "ignore",
      windowsHide: true,
      timeout: 180_000,
    });
  run(prefix, [
    npm(env),
    "install",
    "--global",
    "--prefix",
    prefix,
    "--ignore-scripts",
    "--no-fund",
    "--no-audit",
    ...manifests,
  ]);
  const modules = join(prefix, windows ? "" : "lib", "node_modules");
  run(join(modules, "@anthropic-ai", "claude-code"), ["install.cjs"]);
  run(join(modules, "opencode-ai"), ["postinstall.mjs"]);
}

// Follow the vendor's public stable channel without launching its updater,
// requesting an account, installing a service or changing the user's PATH.
async function download(url, timeout) {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "lookaside.facebook.com" ||
    parsed.username ||
    parsed.password ||
    parsed.port
  )
    throw Error("Unexpected Muse asset origin.");
  const response = await fetch(parsed, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok || !response.body || new URL(response.url).protocol !== "https:")
    throw Error("Muse test dependency unavailable.");
  return response;
}

export async function installMuse(bin, stage = () => {}) {
  const channel = await fetch("https://api.meta.ai/muse-code/channels/muse-stable", {
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!channel.ok) throw Error("Muse stable channel unavailable.");
  const current = await channel.json();
  if (current.channel !== "muse-stable" || !/^\d+\.\d+\.\d+-R\d+(\.\d+)?$/.test(current.version))
    throw Error("Unexpected channel.");
  stage("manifest");
  const release = await (await download(current.manifest_url, 30000)).json();
  const target = { darwin: "aarch64_macos", linux: "x86_linux", win32: "x86_windows" }[
    process.platform
  ];
  const asset = release.artifacts?.[target];
  if (
    release.version !== current.version ||
    release.checksum_algorithm !== "sha256" ||
    !/^[0-9a-f]{64}$/.test(asset?.checksum) ||
    !Number.isSafeInteger(asset.size) ||
    asset.size < 1 ||
    asset.size > 800_000_000
  )
    throw Error("Invalid Muse release.");
  stage("verified manifest, binary download");
  const tmp = join(bin, "muse.partial");
  const hash = createHash("sha256");
  const downloadFile = await download(asset.url, 180_000);
  let bytes = 0;
  await pipeline(
    downloadFile.body,
    async function* count(stream) {
      for await (const chunk of stream) {
        bytes += chunk.length;
        if (bytes > asset.size) throw Error("Oversized Muse download.");
        hash.update(chunk);
        yield chunk;
      }
    },
    createWriteStream(tmp, { flags: "wx", mode: 0o600 }),
  );
  stage("digest");
  if (bytes !== asset.size || hash.digest("hex") !== asset.checksum)
    throw Error("Muse test binary digest mismatch.");
  stage("install in the disposable profile");
  if (!windows) await chmod(tmp, 0o700);
  await rename(tmp, join(bin, windows ? "muse.exe" : "muse"));
  console.log("Verified Muse Code test CLI", current.version, asset.checksum);
}
