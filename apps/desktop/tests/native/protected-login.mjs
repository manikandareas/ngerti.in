// Exercise the native store with synthetic entries and a separate loopback portal.
// Never forward raw assertion failures, database rows or fixture logins to CI.
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { disposableDatabase, stopChild } from "../../scripts/installed-fixture.ts";
import { cargo, native as crate, toolchainEnv } from "../../scripts/toolchain.ts";

const folder = await mkdtemp(join(tmpdir(), "ngertiin-website-"));
const owned = [];
try {
  const { server, env } = await disposableDatabase(folder, owned);
  // Keep the build environment separate from the isolated HTTPS service.
  const compile = Bun.spawnSync(
    [cargo, "test", "--offline", "--locked", "--lib", "--no-run", "--message-format=json"],
    {
      cwd: crate,
      env: toolchainEnv,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  if (compile.exitCode !== 0) throw Error("Could not build the protected-login test client.");
  const [binary] = compile.stdout
    .toString()
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter(
      (result) =>
        result.reason === "compiler-artifact" &&
        result.target?.name === "ngertiin_desktop_core" &&
        result.profile?.test &&
        result.executable,
    )
    .map((result) => result.executable);
  if (!binary) throw Error("Missing native test client.");
  const runtime = {};
  for (const name of [
    "DBUS_SESSION_BUS_ADDRESS",
    "XDG_RUNTIME_DIR",
    "XDG_DATA_HOME",
    "XDG_CONFIG_HOME",
    "LD_LIBRARY_PATH",
    "SystemDrive",
    "ProgramFiles",
    "ProgramFiles(x86)",
    "ProgramData",
    "APPDATA",
    "LOCALAPPDATA",
    "USERPROFILE",
    "HOME",
    "MSYS2_ARG_CONV_EXCL",
  ])
    if (process.env[name]) runtime[name] = process.env[name];
  for (const probe of ["credentials", "native"]) {
    const native = probe === "native";
    const child = Bun.spawn(
      [process.execPath, "--no-env-file", `scripts/probe-website-${probe}.ts`],
      {
        cwd: server,
        env: {
          ...env,
          ...(native ? { ...runtime, NGERTIIN_WEBSITE_PROBE_BIN: binary } : {}),
          TMP: folder,
          TEMP: folder,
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
        ? process.platform === "darwin"
          ? "Verified test Keychain, native fields, simulated decision, TLS portal and one submission."
          : "Verified test-only native store, simulated decision, TLS portal, restart and one submission."
        : `Verified ${passed} protected website policy, expiry, recovery and revocation checks.`,
    );
  }
} finally {
  for (const child of owned.reverse()) await stopChild(child);
  await rm(folder, { force: true, recursive: true });
}
