// Build a fixture containing only tracked, public test inputs. There is no
// build tree, desktop source, renderer entry point or installed dependency.
// The isolated API runs from its own sources beside the WebDriver client.
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const sha = process.env.GITHUB_SHA;
if (!/^[a-f0-9]{40}$/.test(sha ?? "") || !process.env.RUNNER_TEMP)
  throw Error("The test kit requires a source revision and a temporary directory.");
const inputs = new Set([
  ".bun-version",
  ".github/actions/test-installed-desktop/action.yml",
  "apps/server/package.json",
  "apps/server/bun.lock",
  "apps/server/bunfig.toml",
  "apps/server/patches",
  "apps/server/tsconfig.json",
  "apps/server/src",
  ":!apps/server/src/**/*.test.*",
  "packages/pixel-avatar",
  "apps/web/bun.lock",
  "apps/web/bunfig.toml",
  "apps/web/package.json",
  "apps/desktop/package.json",
  "apps/desktop/scripts/installed-*.ts",
  ...[
    "install-package",
    "local-runtime",
    "preview-exchange",
    "profile",
    "project-programs",
    "renderer-identity",
    "target",
    "toolchain",
    "verify-package",
  ].map((name) => `apps/desktop/scripts/${name}.ts`),
  ...[
    "allow-screen.ps1",
    "allow-screen.sh",
    "stop-screen.ps1",
    "stop-screen.sh",
    "conversation.mjs",
    "linux-shell.py",
    "windows-shell.ps1",
    "linux-window.sh",
    "export-window.sh",
    "export-window.ps1",
    "quit-window.ps1",
    "test-audio.sh",
    "offline-acp.mjs",
    "previous-host.mjs",
    "tunnel.mjs",
    "workspace.mjs",
  ].map((name) => `apps/desktop/tests/native/${name}`),
]);
for (const target of ["browser", "node"]) {
  const names =
    target === "browser"
      ? ["terminal", "viewer", "draft", "project-preview"]
      : ["providers", "remote-box"];
  const result = await Bun.build({
    entrypoints: names.map((name) => `apps/desktop/tests/native/${name}.mjs`),
    target,
    metafile: true,
  });
  if (!result.success) throw new AggregateError(result.logs, "Test kit dependency lookup failed.");
  for (const file of Object.keys(result.metafile.inputs)) {
    if (file.includes("node_modules/")) continue;
    if (!/^(apps\/(desktop\/tests\/native|web|runtime\/image)|packages)\//.test(file))
      throw new Error(`Unexpected test input: ${file}`);
    inputs.add(file);
  }
}

// Exercise a real pre-Windows-project API too. Only this public revision's
// service, old tunnel client and their dependencies enter the kit.
const peer = "22ad446735bf0f0c9180d58b53955344ccabb4dc";
const older = join(process.env.RUNNER_TEMP, "previous-api.tar.gz");
if (Bun.spawnSync(["git", "cat-file", "-e", peer]).exitCode !== 0)
  execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", peer]);
execFileSync("git", [
  "archive",
  "--format=tar.gz",
  "--prefix=previous-api/",
  "-o",
  older,
  peer,
  "--",
  ...[
    "tunnel-client",
    "tunnel-status",
    "tunnel-protocol",
    "tunnel-streams",
    "metrics-report",
    "instance-streams",
  ].map((f) => `apps/web/host/main/local-runtime/${f}.ts`),
  ...[...inputs].filter(
    (file) => /^(?::!)?apps\/server\//.test(file) || file === "packages/pixel-avatar",
  ),
]);
execFileSync("git", [
  "archive",
  `--add-file=${older}`,
  "--format=tar.gz",
  "-o",
  join(process.env.RUNNER_TEMP, "installed-tests.tar.gz"),
  sha,
  "--",
  ...inputs,
]);
