// Supplement the installed Mac gateway test. A separate executable uses the
// actual Tauri window and the candidate's staged web and runtime resources.
import { copyFile, mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packagedApp } from "../../scripts/install-package.ts";
import { backend, stopChild } from "../../scripts/installed-fixture.ts";
import { offlineProvider } from "../../scripts/installed-offline.ts";
import { native, root, run } from "../../scripts/toolchain.ts";

const mac = process.platform === "darwin";
if (!["darwin", "linux"].includes(process.platform) || process.env.NGERTIIN_TEST_SESSION !== "1")
  throw Error("Use a disposable native WebKit session.");
const folder = await mkdtemp(join(await realpath(tmpdir()), "Native WebKit "));
const owned = [];
try {
  const source = join(native, "target/debug/examples/webkit");
  const copy = join(folder, "Ngertiin.app");
  const app = mac ? join(copy, "Contents/MacOS/ngertiin-desktop") : join(folder, "bin/webkit");
  if (mac) {
    await run(["/usr/bin/ditto", packagedApp, copy], folder);
    await copyFile(source, app);
    await run(["/usr/bin/codesign", "--force", "--sign", "-", copy], folder);
  } else {
    await mkdir(join(folder, "bin"));
    await mkdir(join(folder, "lib"));
    await symlink(join(root, ".dev/tauri-stage"), join(folder, "lib/Ngertiin"));
    await copyFile(source, app);
  }
  const fixture = await backend(folder, owned);
  const env = {
    ...process.env,
    NGERTIIN_DESKTOP_STARTUP_TRACE: "1",
    HOME: folder,
    NGERTIIN_DESKTOP_HOME: fixture.home,
  };
  await offlineProvider(folder, env);
  const child = Bun.spawn([app], {
    cwd: folder,
    env,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  owned.push(child);
  const stages = new Response(child.stderr)
    .text()
    .then((value) => value.match(/^ngertiin\.startup\.[a-z_]+$/gm));

  const timer = setTimeout(() => child.kill("SIGKILL"), 225000);
  try {
    let passed = false;
    let pending = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
      const lines = (pending + decoder.decode(chunk, { stream: true })).split("\n");
      pending = lines.pop().slice(-64);
      for (const line of lines) {
        if (!/^webkit\.(step\.\d{1,3}|failed|passed)$/.test(line)) continue;
        console.log(line);
        if (line === "webkit.step.3") {
          const code = await fixture.readCode("webkit@example.test");
          child.stdin.write(`${code}\n`);
          await child.stdin.end();
        }
        if (line === "webkit.passed") passed = true;
      }
    }
    if ((await child.exited) !== 0 || !passed) {
      console.error(
        "Observed WebKit startup stages",
        await stages,
        child.exitCode,
        child.signalCode,
      );
      throw Error("Native WebKit workspace check failed.");
    }
    console.log("Verified native WebKit, email login, three modes, offline ACP and chat recovery.");
  } finally {
    clearTimeout(timer);
  }
} finally {
  for (const child of owned.reverse()) await stopChild(child);
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
}
