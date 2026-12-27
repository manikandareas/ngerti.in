// Policy is portable. The native Keychain probe is a macOS-only debug fixture.
// Never forward raw assertion failures, database rows or fixture logins to CI.
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { disposableDatabase, stopChild } from "../../scripts/installed-fixture.ts";

const folder = await mkdtemp(join(tmpdir(), "ngertiin-website-"));
const owned = [];
try {
  const { server, env } = await disposableDatabase(folder, owned);
  const native = process.platform === "darwin";
  const probe = native ? "native" : "credentials";
  const child = Bun.spawn(
    [process.execPath, "--no-env-file", `scripts/probe-website-${probe}.ts`],
    {
      cwd: server,
      env: {
        ...env,
        ...(native ? { HOME: process.env.HOME } : {}),
        TMPDIR: folder,
        LINODE_BYOK_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
        DATABASE_CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
        DATABASE_CREDENTIAL_ENCRYPTION_KEY_ID: "local-dev-v1",
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  owned.push(child);
  const [exit, output, errors] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  const passed = (output.match(/^PASS /gm) ?? []).length;
  if (exit !== 0 || passed === 0) {
    const stages = [
      ...new Set(
        `${output}\n${errors}`.match(
          /(?:probe-website-(?:native|credentials|platform|fixture|recovery)\.ts|website\/tests\.rs):\d+|could not compile|(?:adapter_cases|desktop_to_application) \.\.\. FAILED/g,
        ) ?? [],
      ),
    ];
    throw Error(`Protected login ${probe} failed after ${passed} checks (${stages.join(", ")}).`);
  }
  console.log(
    native
      ? "Verified debug-only Keychain, native fields, simulated decision, TLS portal and one submission."
      : `Verified ${passed} protected website policy, expiry, recovery and revocation checks.`,
  );
} finally {
  for (const child of owned.reverse()) await stopChild(child);
  await rm(folder, { force: true, recursive: true });
}
