// Supplement the installed Mac gateway test. A separate executable uses the
// actual Tauri window and the candidate's staged web and runtime resources.
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packagedApp } from "../../scripts/install-package.ts";
import { backend, stopChild } from "../../scripts/installed-fixture.ts";
import { offlineProvider } from "../../scripts/installed-offline.ts";
import { viewerScript } from "../../scripts/installed-screen.ts";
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
  process.env.NGERTIIN_TEST_BOX = "synthetic";
  const fixture = await backend(folder, owned);
  const viewer = await viewerScript();
  await writeFile(join(fixture.home, "viewer.js"), viewer, { flag: "wx", mode: 0o600 });
  const env = {
    ...process.env,
    NGERTIIN_DESKTOP_STARTUP_TRACE: "1",
    NGERTIIN_TEST_VIEWER_DIGEST: createHash("sha256").update(viewer).digest("hex"),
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
    let context;
    const steps = ["box-start", "box-control", "box-close"];
    let pending = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
      const lines = (pending + decoder.decode(chunk, { stream: true })).split("\n");
      pending = lines.pop().slice(-128);
      for (const line of lines) {
        // Disposable IDs go to the fixture through private pipes only.
        const scope = /^webkit\.scope\.([0-9a-f]{24})\.([0-9a-f]{24})$/.exec(line);
        if (scope) {
          context = { userId: scope[1], teamId: scope[2] };
          continue;
        }
        if (!/^webkit\.(step\.\d{1,3}|failed|passed)$/.test(line)) continue;
        console.log(line);
        if (line === "webkit.step.3") {
          const code = await fixture.readCode("webkit@example.test");
          child.stdin.write(`${code}\n`);
          await child.stdin.flush();
        }
        if (/^webkit\.step\.(?:6[12]|7[123])$/.test(line)) {
          if (!context) throw Error("No test workspace scope.");
          const index = Number(line.slice(-2)) - 71;
          await fixture.testTunnel({ ...context, step: index < 0 ? "harness" : steps[index] });
          child.stdin.write("ok\n");
          await child.stdin.flush();
          if (index === 2) await child.stdin.end();
        }
        if (line === "webkit.step.99" || line === "webkit.step.98") {
          console.log(
            "Verified native WebKit remote Box, view-only start, control and release with synthetic RFB.",
          );
          console.log(
            "Decoded two synthetic Open H.264 rectangles in noVNC",
            line === "webkit.step.99",
          );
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
