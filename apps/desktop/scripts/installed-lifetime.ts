// The launcher alone keeps the child alive. Verify the actual packaged
// executable without credentials, a model, or a conversation.
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { freePort, stopChild, until } from "./installed-fixture";

import { checkInstalledJobs, jobEnvironment } from "./installed-jobs";

export async function checkRuntimeLifetime(runtime: string, folder: string) {
  const home = join(folder, "Runtime lifetime");
  await mkdir(home);
  const config = join(home, "openab.toml");
  const suffix = process.platform === "win32" ? ".exe" : "";
  const node = join(runtime, `node${suffix}`);
  await writeFile(
    config,
    `[agent]
command = ${JSON.stringify(node)}
args = ["--version"]
working_dir = ${JSON.stringify(home)}
inherit_env = []
`,
    { mode: 0o600 },
  );
  async function start() {
    const port = await freePort();
    const host = `127.0.0.1:${port}`;
    const env = {
      ...jobEnvironment(runtime, node, home),
      HOME: home,
      USERPROFILE: home,
      TEMP: home,
      TMP: home,
      SystemRoot: process.env.SystemRoot,
      OPENAB_DESKTOP_LIFETIME: "stdin",
      GATEWAY_LISTEN: host,
      GATEWAY_ALLOWED_USERS: "acp_client",
      OPENAB_ACP_ENABLED: "true",
      OPENAB_ACP_AUTH_KEY: randomBytes(32).toString("hex"),
      OPENAB_ACP_CONTROL_KEY: randomBytes(32).toString("hex"),
    };
    const child = Bun.spawn([join(runtime, `openab${suffix}`), "run", "-c", config], {
      cwd: home,
      env,
      stdin: "pipe",
      stdout: "ignore",
      stderr: "pipe",
    });
    const diagnostic = new Response(child.stderr)
      .text()
      .then((line) => line.includes("cannot be locked"));
    const ready = async () => {
      if (child.exitCode !== null) throw Error("The packaged runtime ended before readiness.");
      return fetch(`http://${host}/`, { signal: AbortSignal.timeout(1000) })
        .then((r) => r.status < 500)
        .catch(() => false);
    };
    return {
      child,
      diagnostic,
      ready,
      jobs: () => checkInstalledJobs(host, env.OPENAB_ACP_CONTROL_KEY, node, home),
    };
  }
  for (let index = 0; index < 2; index++) {
    const active = await start();
    try {
      await until("a live packaged runtime", active.ready, 25000);
      if (index === 0) {
        await active.jobs();
        const second = await start();
        try {
          await until(
            "exclusive runtime home ownership",
            async () => second.child.exitCode !== null,
            12000,
          );
          if (!second.child.exitCode)
            throw Error("The second runtime did not reject the occupied home.");
          if (!(await second.diagnostic))
            throw Error("The second runtime did not report the profile lock.");
          if (!(await active.ready()))
            throw Error("The original runtime was disturbed by the second launch.");
        } finally {
          await stopChild(second.child);
        }
      }
      await active.child.stdin.end();
      await until(
        "shutdown on launcher pipe loss",
        async () => active.child.exitCode !== null,
        20000,
      );
      if (active.child.exitCode !== 0) throw Error("The runtime did not stop gracefully.");
    } finally {
      await stopChild(active.child);
    }
  }
  console.log("Verified exclusive runtime ownership, launcher loss and restart.");
}
