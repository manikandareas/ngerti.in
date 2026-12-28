import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { packagedApp } from "./install-package";
import { checkRemoteBox } from "./installed-box";
import { checkCli } from "./installed-cli";
import { checkCloudExport } from "./installed-cloud";
import { checkDownload, checkLinkedFiles } from "./installed-download";
import { checkEditor } from "./installed-editor";
import { backend, freePort, stopChild, until } from "./installed-fixture";
import { checkRuntimeLifetime } from "./installed-lifetime";
import { enrollFactor } from "./installed-mfa";
import { offlineProvider } from "./installed-offline";
import { checkPreviousService } from "./installed-peer";
import { checkTasks } from "./installed-project";
import { installedScreen } from "./installed-screen";
import { checkFirstServer, checkSelectedServer } from "./installed-server";
import { checkSessions } from "./installed-sessions";
import { linuxShell, windowsShell } from "./installed-shell";
import { afterShutdown, checkUpgrade } from "./installed-upgrade";
import { checkVoice } from "./installed-voice";
import { runner, verifiedCandidate } from "./preview-exchange";
import { loadProfile, prepareHome } from "./profile";
import { desktop, run } from "./toolchain";
import { fingerprint, installer, verifyInstalled } from "./verify-package";

type Fixture = Awaited<ReturnType<typeof backend>>;
const windows = process.platform === "win32";
const mac = process.platform === "darwin";
const external = process.env.NGERTIIN_INSTALLED_ROOT;
if (!external && process.env.RUNNER_ENVIRONMENT !== "github-hosted")
  throw new Error("Set NGERTIIN_INSTALLED_ROOT to a disposable installed copy outside hosted CI.");
// Tauri rejects an executable launched through any symlink on macOS.
// The hosted runner's /var/folders temporary path is under /private/var.
const folder = await mkdtemp(
  join(
    await realpath(windows ? (process.env.RUNNER_TEMP ?? tmpdir()) : tmpdir()),
    "Ngertiin installed ",
  ),
);
const owned: Bun.Subprocess[] = [];
const env = { ...process.env };
// Redirect the entire Linux desktop environment into the disposable home.
// Windows uses the hosted runner's native known folder for Downloads.
if (process.platform === "linux") env.HOME = folder;
const destination = external
  ? resolve(external)
  : mac
    ? join(folder, "Ngertiin.app")
    : windows
      ? join(folder, "Ngertiin installed")
      : "/";
let installed = false;
let lifetimeFailure: Error | undefined;
let profileFailure = false;
const transferred = !external && process.env.NGERTIIN_FRESH_INSTALL === "1";
const checkVersions = transferred || Boolean(external && process.env.NGERTIIN_REFERENCE_ROOT);

async function prepare(previous = false, initial = false) {
  const name = previous ? "previous" : "current";
  if (external && previous) {
    if (!process.env.NGERTIIN_REFERENCE_ROOT || process.platform !== "linux")
      throw new Error("A locally installed Linux comparison build is required.");
    return join(resolve(process.env.NGERTIIN_REFERENCE_ROOT), "usr/bin/ngertiin-desktop");
  }
  const receipt = transferred
    ? await verifiedCandidate(
        join(runner().temp, `preview-${name}`),
        previous ? (process.env.NGERTIIN_PREVIOUS_SHA ?? "") : runner().sha,
      )
    : undefined;
  if (!external) {
    if (mac) {
      if (receipt) {
        if (installed) await rm(destination, { recursive: true });
        await run(["/usr/bin/ditto", "-x", "-k", receipt.file, folder], folder);
        // ditto preserves the executable's signature and resource forks.
        await run(["/usr/bin/codesign", "--verify", "--strict", destination], folder);
      } else await run(["/usr/bin/ditto", packagedApp, destination], folder);
    } else if (windows) {
      // The reference predates the hook that removes an older revision's
      // hashed assets. Exercise its supported downgrade path explicitly.
      // The current installer itself must handle the in-place upgrade.
      if (installed && previous) {
        const removed = spawnSync(
          join(destination, "uninstall.exe"),
          ["/S", "/UPDATE", `_?=${destination}`],
          { cwd: folder, windowsVerbatimArguments: true, timeout: 90000 },
        );
        if (
          removed.status !== 0 ||
          (await Bun.file(join(destination, "ngertiin-desktop.exe")).exists())
        )
          throw new Error("NSIS could not remove the newer app before rollback.");
      }
      // NSIS consumes the remainder of the command line after /D=, without quotes.
      const result = spawnSync(receipt?.file ?? (await installer()), ["/S", `/D=${destination}`], {
        cwd: folder,
        windowsVerbatimArguments: true,
        timeout: 180000,
      });
      if (result.status !== 0) throw new Error("NSIS installation failed.");
      if (initial)
        await writeFile(join(destination, "Unrelated.txt"), "Preserve this file", { flag: "wx" });
      else if (
        (await readFile(join(destination, "Unrelated.txt"), "utf8")) !== "Preserve this file"
      )
        throw new Error("The installer removed an unrelated file.");
    } else
      await run(
        ["sudo", "apt-get", "install", "-y", "--reinstall", receipt?.file ?? (await installer())],
        folder,
      );
    installed = true;
  }
  const app = await verifyInstalled(destination, receipt?.resources);
  if (mac && (await realpath(app)) !== app)
    throw new Error("The test app must launch from its physical path.");
  const resources = mac
    ? join(destination, "Contents", "Resources")
    : windows
      ? destination
      : join(destination, "usr/lib/Ngertiin");
  const runtime = join(resources, "local-runtime");
  for (const name of ["node", "openab"]) {
    const program = join(runtime, windows ? `${name}.exe` : name);
    await run([program, "--version"], folder, {
      ...env,
      PATH: windows ? join(env.SystemRoot ?? "C:\\Windows", "System32") : "/usr/bin:/bin",
    });
  }
  if (initial) {
    if (transferred || process.env.NGERTIIN_TEST_VENDOR_BIN) {
      // Run the native profile probes before starting the workspace and
      // exposing any disposable account credentials or the offline test CLI.
      try {
        await run(
          [
            join(runtime, windows ? "node.exe" : "node"),
            "--experimental-strip-types",
            "--disable-warning=ExperimentalWarning",
            join(desktop, "tests/native/providers.mjs"),
          ],
          folder,
          env,
        );
      } catch {
        profileFailure = true;
        console.error("Failed native provider checks. Continuing independent installed tests.");
      }
    }
    try {
      await checkRuntimeLifetime(runtime, folder);
    } catch (error) {
      // Run independent installed UI checks even if the disposable launcher
      // probe failed. The job still requires both checks to succeed.
      lifetimeFailure = error instanceof Error ? error : new Error("Runtime lifetime test failed.");
      console.error(lifetimeFailure.message);
    }
  }
  console.log("Installed resource checks and bundled executable probes passed.");
  return app;
}

async function secondLaunch(app: string, home: string) {
  const second = Bun.spawn([app], {
    cwd: folder,
    env: { ...env, NGERTIIN_DESKTOP_HOME: home },
    stdout: "ignore",
    stderr: "ignore",
  });
  owned.push(second);
  const code = await Promise.race([second.exited, Bun.sleep(20_000).then(() => -1)]);
  if (code !== 0) throw new Error("Relaunch did not activate the existing instance.");
  console.log("Second launch exited without starting another host.");
}

async function checkMac(app: string, fixture: Fixture, previousCookie?: string) {
  // WKWebView has no desktop WebDriver. Exercise the installed gateway here.
  const child = Bun.spawn([app], {
    cwd: folder,
    env: { ...env, NGERTIIN_DESKTOP_HOME: fixture.home, NGERTIIN_DESKTOP_STARTUP_TRACE: "1" },
    stdout: "ignore",
    stderr: "pipe",
  });
  owned.push(child);
  void (async () => {
    const decoder = new TextDecoder();
    let rest = "";
    for await (const data of child.stderr) {
      const list = (rest + decoder.decode(data, { stream: true })).split("\n");
      rest = list.pop()?.slice(-64) ?? "";
      for (const line of list) if (/^ngertiin\.startup\.[a-z_]+$/.test(line)) console.log(line);
    }
  })().catch(() => {});
  const verified =
    spawnSync("/usr/bin/codesign", ["--verify", app], { cwd: folder, stdio: "ignore" }).status ===
    0;
  console.log("Mac executable signature verifies locally", verified);
  let lastStatus = 0;
  await until(
    "the installed Mac window",
    async () => {
      if (child.exitCode !== null || child.signalCode)
        throw new Error(`Installed Mac process exited (${child.exitCode ?? child.signalCode}).`);
      const response = await fetch(fixture.gateway, { signal: AbortSignal.timeout(2000) }).catch(
        () => null,
      );
      if (!response) return false;
      if (response.status !== lastStatus) {
        lastStatus = response.status;
        console.log("Mac account gateway HTTP status", lastStatus);
      }
      return response.ok && (await response.text()).includes('id="root"');
    },
    60000,
  );
  await secondLaunch(app, fixture.home);
  const email = "mac-install@example.test";
  async function api(path: string, body?: object, cookie?: string) {
    return fetch(`${fixture.gateway}/_workspace/auth/${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        origin: fixture.gateway,
        "x-ngertiin-client": "workspace",
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  }
  if (previousCookie) {
    if (!(await api("me", undefined, previousCookie)).ok)
      throw new Error("Saved Mac session was rejected.");
    await stopChild(child);
    return previousCookie;
  }
  if (!(await api("email/request-code", { email })).ok)
    throw new Error("Mac test inbox unavailable");
  const result = await api("email/verify-code", { email, code: await fixture.readCode(email) });
  const cookie = result.headers.get("set-cookie")?.split(";")[0];
  if (!result.ok || !cookie || !(await api("me", undefined, cookie)).ok)
    throw new Error("Mac account verification failed");
  console.log("The installed Mac account gateway completed HTTPS sign-in.");
  await stopChild(child);
  return cookie;
}

async function checkWebview(app: string, fixture: Fixture, peer?: "previous" | "cloud") {
  const bin = peer ? "" : await offlineProvider(folder, env);
  const cli = prepareHome(join(folder, "Standalone CLI"));
  env.NGERTIIN_AGENT_HOME = cli;
  const shell = peer ? undefined : await linuxShell(folder, owned);
  const nativeDriver = process.env.NGERTIIN_TEST_NATIVE_DRIVER;
  const port = await freePort();
  const nativePort = await freePort();
  const local = `http://127.0.0.1:${port}`;
  const driver = Bun.spawn(
    [
      process.env.NGERTIIN_TEST_DRIVER ?? "tauri-driver",
      ...(nativeDriver ? ["--native-driver", nativeDriver] : []),
      "--port",
      String(port),
      "--native-port",
      String(nativePort),
    ],
    {
      cwd: peer === "cloud" ? fixture.home : folder,
      env: {
        ...env,
        ...(peer === "cloud" && process.platform === "linux"
          ? { HOME: fixture.home, GIO_USE_VFS: "local", GIO_USE_VOLUME_MONITOR: "unix" }
          : {}),
        NGERTIIN_DESKTOP_HOME: fixture.home,
        NGERTIIN_DESKTOP_STARTUP_TRACE: "1",
      },
      stdout: "ignore",
      stderr: "ignore",
    },
  );
  owned.push(driver);
  await until("the native WebDriver", async () => {
    if (driver.exitCode !== null) throw new Error("Tauri WebDriver exited at startup.");
    return fetch(`${local}/status`)
      .then((r) => r.ok)
      .catch(() => false);
  });
  async function rpc(path: string, body?: object, method = "POST") {
    const response = await fetch(local + path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
    const result = await response.json();
    if (!response.ok) {
      // Use an allowlist of known startup diagnostics. Raw driver output can
      // include browser arguments, paths and workspace request bodies.
      const hint =
        path === "/session"
          ? [
              "DevToolsActivePort",
              "cannot connect",
              "not reachable",
              "failed to start",
              "user data directory",
              "only supports",
              "cannot find",
              "no such window",
            ].find((text) =>
              String(result.value?.message).toLowerCase().includes(text.toLowerCase()),
            )
          : undefined;
      throw new Error(
        `WebDriver ${path.split("/").pop()} failed (${response.status}, ${result.value?.error ?? "unknown"}${hint ? `, ${hint}` : ""}).`,
      );
    }
    return result.value;
  }
  async function start(program = app, version?: "reference" | "candidate") {
    // EdgeDriver otherwise selects a new temporary folder for every session,
    // overriding Tauri's private, per-manager data directory. A brand new
    // server-selection profile has no manager until its first launch.
    const webviewOptions =
      windows && (await Bun.file(join(fixture.home, "profile.json")).exists())
        ? {
            userDataFolder: prepareHome(
              join(fixture.home, "webkit", loadProfile(fixture.home).managerId),
            ),
          }
        : undefined;
    const session = await rpc("/session", {
      capabilities: {
        alwaysMatch: { "tauri:options": { application: program, args: [], webviewOptions } },
      },
    });
    const path = `/session/${session.sessionId}`;
    const evaluate = (script: string, ...args: unknown[]) =>
      rpc(`${path}/execute/sync`, { script, args });
    const runAsync = async (script: string, ...args: unknown[]) => {
      const result = await rpc(`${path}/execute/async`, {
        script: `
        const done=arguments[arguments.length-1];
        (async function(){${script}}).apply(null,arguments).then(value=>done({value}),()=>done({failed:true}));`,
        args,
      });
      if (result.failed) throw new Error("Installed workspace action was rejected.");
      return result.value;
    };
    await rpc(`${path}/timeouts`, { script: 60_000 });
    await until(
      "the bundled workspace",
      async () =>
        evaluate(
          `return window.ngertiinDesktop?.platform===arguments[0] && !!document.querySelector('#root')?.children.length`,
          process.platform,
        ),
      60000,
    );
    console.log(`Bundled workspace loaded in ${session.capabilities.browserName}.`);
    const request = (route: string, method = "GET", body?: object) =>
      runAsync(
        `
      const [route,method,body]=arguments;
      const response=await fetch("/_workspace"+route,{method, headers:{"x-ngertiin-client":"workspace","content-type":"application/json"},body:body?JSON.stringify(body):undefined});
      if (route==="/agent/devices" && response.ok) return (await response.json()).devices.map(({mode,online,platform,allowLocalExec})=>({mode,online,platform,allowLocalExec}));
      return response.status;`,
        route,
        method,
        body,
      );
    const success = async (route: string, method: string, body?: object) => {
      const status = await request(route, method, body);
      if (status < 200 || status >= 300)
        throw new Error(`Workspace ${method} ${route} returned ${status}.`);
    };
    const login = async (email: string) => {
      await success("/auth/email/request-code", "POST", { email });
      await success("/auth/email/verify-code", "POST", {
        email,
        code: await fixture.readCode(email),
      });
      await success("/auth/me", "GET");
    };
    const mode = async (next?: string, files = false) => {
      const status = await runAsync(
        `
        const state=await window.ngertiinDesktop.localRuntime(arguments[0]?{action:"set_mode",mode:arguments[0],bridgeLocalFiles:arguments[1]}:"status");
        return {phase:state.phase,mode:state.mode,files:state.bridgeLocalFiles};`,
        next,
        files,
      );
      const expected = next ?? "client_only";
      const thin = expected === "client_only";
      if (
        status.mode !== expected ||
        status.phase !== (thin ? "stopped" : "running") ||
        Boolean(status.files) !== files
      )
        throw new Error(`Unexpected runtime state for ${expected} (${status.phase}).`);
      let observed = "";
      await until(
        `the server to observe ${expected}`,
        async () => {
          const devices = await request("/agent/devices");
          if (!Array.isArray(devices) || devices.length > 1)
            throw new Error("Unexpected device registration count.");
          const local = await runAsync(`
           const { phase, deviceId } = await window.ngertiinDesktop.localRuntime("status");
           return { phase, saved: !!deviceId };`);
          const device = devices[0];
          const progress = JSON.stringify({
            phase: local.phase,
            saved: local.saved,
            count: devices.length,
            online: !!device?.online,
            matchesHost: device?.platform === process.platform,
            bridge: device?.mode === "bridge",
            exec: !!device?.allowLocalExec,
          });
          if (progress !== observed) {
            console.log("Local registration", progress);
            observed = progress;
          }
          if (thin) return !devices[0]?.online;
          const full = expected === "full_local_runtime";
          return (
            devices[0]?.online &&
            devices[0].platform === process.platform &&
            devices[0].mode === (full ? "full_runtime" : "bridge") &&
            // 22ad4467 exposed the saved grant in Bridge. The peer probe
            // also checks that this cannot open an execution stream.
            ((peer === "previous" && !full) || devices[0].allowLocalExec === full)
          );
        },
        45_000,
      );
      console.log(`Verified ${expected} against the API.`);
    };
    return {
      login,
      mode,
      success,
      request,
      evaluate,
      actions: (actions: unknown[]) => rpc(`${path}/actions`, { actions }),
      runAsync,
      close: async () => {
        // Closing a window can intentionally leave the tray app running.
        // Exercise Quit before releasing the WebKit session and its driver.
        if (
          (process.platform === "linux" && process.env.NGERTIIN_TEST_SHELL === "1") ||
          (windows && version && process.env.NGERTIIN_TEST_DISPLAY === "1")
        ) {
          const stops = async () =>
            (await readFile(join(fixture.home, "tauri.log"), "utf8"))
              .split("\n")
              .filter((line) => line.includes('"desktop.stopped"')).length;
          const before = await stops();
          await run(
            windows
              ? [
                  "powershell.exe",
                  "-NoProfile",
                  "-NonInteractive",
                  "-File",
                  join(desktop, "tests/native/quit-window.ps1"),
                  program,
                ]
              : [
                  "bash",
                  join(desktop, "tests/native/linux-window.sh"),
                  program,
                  "quit",
                  fixture.home,
                ],
            desktop,
          );
          // Both native scripts wait for the original process to exit. The
          // pinned reference predates the final log flush, so its shutdown
          // proof is the native exit, closed gateway and retained profile.
          if (version !== "reference")
            await until("the installed Quit action", async () => (await stops()) === before + 1);
          await afterShutdown(fixture.gateway);
          await rpc(path, undefined, "DELETE").catch((err) => {
            if (!(err instanceof Error && /invalid session id|no such window/.test(err.message)))
              throw err;
          });
          return;
        }
        await rpc(path, undefined, "DELETE");
      },
    };
  }
  const checkFactor = peer ? undefined : await enrollFactor(fixture);
  const verifyIcon = async (client: Awaited<ReturnType<typeof start>>, restored: boolean) => {
    const ok = await client.runAsync(
      `
      const [previous,next]=arguments;
      const {appGetAppIcon,appSetAppIcon}=window.api;
      if(await appGetAppIcon()!==previous) return false;
      if(await appSetAppIcon('G4').then(()=>true,()=>false))return false;
      if(await appGetAppIcon()!==previous)return false;
      await appSetAppIcon(next);
      return await appGetAppIcon()===next;
    `,
      restored ? "B2" : "A",
      restored ? "A" : "B2",
    );
    if (!ok) throw new Error("The window icon did not survive a change and reset.");
  };
  let importsVerified = false;
  const failed = new Set<string>();
  async function independently(name: string, check: () => Promise<unknown>) {
    if (failed.has(name)) return;
    try {
      await check();
    } catch (err) {
      failed.add(name);
      // Only these test-owned stages may be reported. Never print request
      // payloads, paths, OS error messages or native observations.
      const stage =
        err instanceof Error &&
        /^(Installed [a-z]+ failed at [a-zA-Z -]+\.|Task browser failed at [a-zA-Z -]+\.|The installed tunnel failed the [a-z_-]+ check\.|Timed out waiting for (?:the [A-Za-z -]+ action|Thin client in Settings)\.|Workspace (GET|POST|PATCH) (retention|retention-preview) returned \d{3} \([a-z_ ]+\)\.)$/.test(
          err.message,
        )
          ? err.message
          : "Check did not complete.";
      const origin =
        err instanceof Error ? err.stack?.match(/installed-[a-z-]+\.ts:\d+:\d+/g)?.slice(0, 3) : [];
      console.error("Installed check failed", name, stage, origin);
      if (name === "conversation") {
        const markers = ["version", "auth", "acp", "init", "session", "prompt", "cancelled"];
        const reached = await Promise.all(
          markers.map(
            async (item) => (await Bun.file(join(bin, `.test-${item}`)).exists()) && item,
          ),
        );
        console.error("Offline CLI stages", reached.filter(Boolean));
      }
    }
  }
  if (peer === "cloud") await checkFirstServer(fixture, start);
  const first = await start();
  let teamId: string;
  try {
    await secondLaunch(app, fixture.home);
    await first.login("one@example.test");
    if (peer === "cloud") await checkSelectedServer(first.runAsync, fixture.origin);
    teamId = await first.runAsync(`
      const result=await fetch("/_workspace/teams",{method:"POST",headers:{"x-ngertiin-client":"workspace","content-type":"application/json"},body:JSON.stringify({name:"Installed client"})});
      if (!result.ok) return null;
      return (await result.json()).team.id;`);
    if (!teamId) throw new Error("The fixture team could not be created.");
    await first.evaluate("window.location.reload();return true;");
    await until(
      "the authenticated workspace",
      async () =>
        first.evaluate(
          "return document.body.innerText.includes('one@example.test') || document.body.innerText.includes('Installed client')",
        ),
      45_000,
    );
    await first.mode();
    if (peer) {
      if (peer === "previous") await checkPreviousService(first, teamId, folder);
      else await checkCloudExport(first.runAsync, teamId, app, fixture.home);
      return;
    }
    await verifyIcon(first, false);
    await shell?.(first, teamId);
    if (windows) await independently("Windows shell", () => windowsShell(app, first, teamId));
    await independently("remote Box", () =>
      checkRemoteBox(folder, teamId, fixture.testTunnel, first.evaluate, first.runAsync),
    );
    const checkSwitched = await checkSessions(first.runAsync, folder, teamId).catch((error) => {
      // Independent mode, transfer and terminal tests must still run. Keep
      // any failure fatal, including a reader missing from the installation.
      if (/^(Local (claude-code|codex) session failed at|Setup sync failed at)/.test(error.message))
        console.error(error.message);
      else console.error("Installed session import or setup sync failed.");
      return null;
    });
    const project = join(folder, "Checkouts 日本").replaceAll("\\", "/");
    await mkdir(project);
    await run(["git", "init", "-q", "-b", "main"], project);
    await writeFile(join(project, "Notes 日本.txt"), "Local fixture\r\n");
    await writeFile(
      join(project, "build.sh"),
      `set -eu
{ echo '<!doctype html><title>Preview</title><h1>Task build</h1><pre>'
  cat 'Notes 日本.txt' 'Document 日本.txt'
  echo '</pre>'
} > preview.html
echo 'Created preview'
`,
    );
    await run(["git", "add", "--", "."], project);
    await run(
      [
        "git",
        "-c",
        "user.name=Local tester",
        "-c",
        "user.email=fixture@example.invalid",
        "commit",
        "-qm",
        "fixture",
      ],
      project,
    );
    await run(["git", "branch", "terminal-test"], project);
    await run(["git", "config", "user.name", "Local tester"], project);
    await run(["git", "config", "user.email", "fixture@example.test"], project);
    const checkProject = async (bridge: boolean) => {
      const state = await first.runAsync(
        `
        const [teamId, rootPath, bridge] = arguments;
        const headers={"x-ngertiin-client":"workspace","content-type":"application/json"};
        const query="?teamId="+encodeURIComponent(teamId);
        const list=await fetch("/_workspace/agent/devices",{headers});
        const {deviceId}=(await list.json()).devices[0];
        const url="/_workspace/agent/projects";
        const response=await fetch(url+query,{method:"POST",headers,body:JSON.stringify({deviceId,rootPath,name:"Disposable project"})});
        if (bridge || !response.ok) return {status:response.status,code:(await response.json()).error?.code};
        const project=await response.json();
        const base=url+"/"+encodeURIComponent(project.id);
        const files=await fetch(base+"/files"+query,{headers});
        const choices=await fetch(base+"/checkouts"+query,{headers});
        return {status:response.status,id:project.id,files:files.ok && (await files.json()).paths.includes("Notes 日本.txt"),checkouts:choices.ok && (await choices.json()).canWorktree};`,
        teamId,
        project,
        bridge,
      );
      if (bridge ? ![403, 409].includes(state.status) : !state.files || !state.checkouts) {
        console.error("Project host check", Number(state.status), {
          reason: /^project_[a-z_]{1,50}$/.test(state.code) ? state.code : undefined,
          files: !!state.files,
          checkouts: !!state.checkouts,
        });
        throw new Error(
          `Project checks failed in ${bridge ? "Bridge" : "Full Local"} (${state.status}, ${state.code ?? "folder or Git unavailable"}).`,
        );
      }
      console.log(
        bridge
          ? "The installed Bridge refused project execution."
          : "The installed Full Local tunnel inspected Git and indexed a Unicode file.",
      );
      return state.id;
    };
    const downloads = join(windows ? homedir() : folder, "Downloads");
    await mkdir(downloads, { recursive: true });
    await checkDownload(first.runAsync, downloads, teamId);
    let browser = false;
    const tunnel = async (step: "bridge" | "disabled" | "full") => {
      const name = crypto.randomUUID();
      const sample = join(downloads, "Ngertiin", `Test 日本 ${name}.txt`);
      const target = await first.runAsync(
        `
        await window.ngertiinDesktop.trayScope(arguments[0]);
        const {id:userId} = await (await fetch("/_workspace/auth/me",{headers:{"x-ngertiin-client":"workspace"}})).json();
        const {deviceId}=await window.ngertiinDesktop.localRuntime("status");
        const state=await window.ngertiinDesktop.controlStatus();
        return {userId,deviceId,unavailable:!state.ownerVerification};`,
        teamId,
      );
      const proof = await fixture.testTunnel({ step, teamId, name, downloads, ...target });
      if (step === "bridge") {
        if ((await readFile(sample, "utf8")) !== "Desktop transfer · 雪")
          throw new Error("Incorrect downloaded content.");
        await rm(sample);
        browser = !proof.missingBrowser;
        if (proof.missingBrowser) {
          if (!external) throw new Error("A native test browser is missing from this runner.");
          console.log("No standalone browser in this test environment.");
        } else
          console.log(
            "Verified isolated browser tabs, saved file, navigation, input, network recording, video replay and restart.",
          );
        if (target.unavailable)
          console.log(
            "The installed Bridge refused upload and replacement without owner verification.",
          );
      }
      console.log(`Verified installed file policy for ${step}.`);
    };
    const conversation = await readFile(join(desktop, "tests/native/conversation.mjs"), "utf8");
    let sid: string | undefined;
    const exercise = async (scenario: string, task?: string) => {
      const result = await first.runAsync(
        `
        ${conversation}
        const {deviceId}=await window.ngertiinDesktop.localRuntime("status");
        const {id}=await (await fetch("/_workspace/auth/me",{headers:{"x-ngertiin-client":"workspace"}})).json();
        return await window.testConversation(arguments[0],"local_"+id+"_"+deviceId+"_opencode",arguments[1],arguments[2]);
      `,
        teamId,
        scenario,
        task ?? sid ?? null,
      );
      if (!result?.ok) throw Error(`Installed ${scenario} failed at ${result?.stage}.`);
      if (!task && result.sid) sid = result.sid;
      if (
        scenario === "stop" &&
        (await readFile(join(bin, ".test-cancelled"), "utf8")) !== "cancelled"
      )
        throw Error("The offline ACP process did not confirm cancellation.");
      console.log(`Verified installed conversation: ${scenario}.`);
    };
    let reopenTasks: Awaited<ReturnType<typeof checkTasks>> | undefined;
    let checkout: string | undefined;
    for (let cycle = 0; cycle < 2; cycle++) {
      await first.mode("device_bridge", cycle === 0);
      if (cycle === 0) await checkProject(true);
      await tunnel(cycle === 0 ? "bridge" : "disabled");
      await first.mode("full_local_runtime");
      await independently("conversation", async () => {
        const scope = await first.runAsync(`
          const {deviceId} = await window.ngertiinDesktop.localRuntime("status");
          const {id:userId} = await (await fetch("/_workspace/auth/me",{headers:{"x-ngertiin-client":"workspace"}})).json();
          return {userId,deviceId};
        `);
        if (!cycle && (transferred || process.env.NGERTIIN_TEST_PREVIOUS_API === "1")) {
          await fixture.testTunnel({ ...scope, teamId, step: "previous-host" });
          console.log("Verified refusal with the pre-Windows-project tunnel client.");
        }
        await fixture.testTunnel({ ...scope, teamId, step: "harness" });
        console.log("Verified the installed local CLI, login and OpenAB registration.");
        for (const scenario of cycle === 0
          ? ["stream", "attachment", "stop", "deny", "allow", "tracking", "dm", "group"]
          : ["restart"])
          await exercise(scenario);
      });
      await independently("projects", async () => {
        const projectId = await checkProject(false);
        if (cycle === 0)
          reopenTasks = await checkTasks(first.runAsync, teamId, project, projectId, browser);
        else if (reopenTasks) {
          const reopened = await reopenTasks();
          checkout = reopened.path;
          await independently("retention", async () => {
            const restored = await reopened.retention();
            if (windows) {
              await exercise("restart", restored);
              console.log("Verified native session resume in the re-created checkout.");
            }
          });
        }
      });
      if (cycle === 0) await tunnel("full");
      if (cycle === 0)
        await independently("personal screen", () =>
          installedScreen(app, teamId, fixture.home, first.evaluate, first.runAsync),
        );
      if (cycle === 1 && !failed.has("conversation") && !failed.has("projects")) {
        await independently("workspace", async () => {
          const workspace = await readFile(join(desktop, "tests/native/workspace.mjs"), "utf8");
          const result = await first.runAsync(
            `${workspace}
window.workspaceSteps = window.testWorkspace(arguments[0]);
return (await window.workspaceSteps.next()).value;`,
            !!checkSwitched,
          );
          if (!result?.chat) throw Error(`Installed workspace failed at ${result?.stage}.`);
          await independently("voice", () => checkVoice(app, first));
          const completed = await first.runAsync(`
            const steps = window.workspaceSteps;
            delete window.workspaceSteps;
            return (await steps.next()).value;`);
          if (!completed?.ok) throw Error(`Installed workspace failed at ${completed?.stage}.`);
          console.log(
            "Verified search, Board, Marketplace, preferences, Goal chat, Routine and team isolation.",
          );
        });
      }
      const editPath = checkout;
      if (editPath) await independently("Code editor", () => checkEditor(first, editPath));
      await first.mode("client_only");
    }
    await independently("standalone CLI", () =>
      checkCli(
        first,
        folder,
        join(destination, windows ? "" : "usr/lib/Ngertiin", "local-runtime"),
        cli,
        fixture.origin,
      ),
    );
    await first.mode("client_only");
    await first.mode("device_bridge");
    const checkOldLink = await checkLinkedFiles(first.runAsync, fixture, teamId);
    await first.login("two@example.test");
    await checkOldLink();
    await checkSwitched?.();
    await first.mode();
    await first.success("/auth/sessions/current", "DELETE");
    console.log("Account switch stopped the previous host and logout succeeded.");
    importsVerified = !!checkSwitched;
  } finally {
    await first.close();
    if (peer) await stopChild(driver);
  }
  await afterShutdown(fixture.gateway);
  const second = await start();
  try {
    if ((await second.request("/auth/me")) !== 401)
      throw new Error("Logout was not preserved across restart.");
    console.log("Reopened the installed application after logout.");
    await verifyIcon(second, true);
    console.log("Verified installed window icon selection, restart and reset.");
    await checkFactor?.(second.runAsync);
  } finally {
    await second.close();
  }
  if (checkVersions) await checkUpgrade(folder, fixture, teamId, start, prepare);
  if (failed.size) throw Error(`Installed checks failed for ${[...failed].join(", ")}`);
  if (!importsVerified) throw Error("Installed session import or setup sync failed.");
}

try {
  const app = await prepare(false, true);
  const fixture = await backend(folder, owned);
  console.log("Disposable replica set and HTTPS account service ready.");
  let peerFailure = false;
  if (transferred || process.env.NGERTIIN_TEST_PREVIOUS_API === "1") {
    const isolated: Bun.Subprocess[] = [];
    try {
      const previousFolder = join(folder, "Earlier API");
      await mkdir(previousFolder, { mode: 0o700 });
      const previous = await backend(previousFolder, isolated, undefined, fixture);
      if (mac) await checkMac(app, previous);
      else await checkWebview(app, previous, "previous");
      await afterShutdown(previous.gateway);
      console.log("Verified backwards compatibility with service 22ad4467.");
    } catch (error) {
      peerFailure = true;
      const line =
        error instanceof Error && error.stack?.match(/installed-[a-z-]+\.ts:\d+:\d+/g)?.slice(0, 3);
      console.error("Previous API check failed", line);
    } finally {
      for (const process of isolated.reverse()) await stopChild(process);
    }
  }
  if (
    !mac &&
    process.env.NGERTIIN_TEST_DISPLAY === "1" &&
    (transferred || process.env.NGERTIIN_TEST_PREVIOUS_API === "1")
  ) {
    const isolated: Bun.Subprocess[] = [];
    try {
      const cloudFolder = join(folder, "Cloud export");
      await mkdir(cloudFolder, { mode: 0o700 });
      const cloud = await backend(cloudFolder, isolated, undefined, {
        databaseProgram: fixture.databaseProgram,
        cloud: true,
      });
      await checkWebview(app, cloud, "cloud");
      await afterShutdown(cloud.gateway);
    } catch (error) {
      peerFailure = true;
      const line =
        error instanceof Error && error.stack?.match(/installed-[a-z-]+\.ts:\d+:\d+/g)?.slice(0, 3);
      console.error("Private Cloud export check failed", line);
    } finally {
      for (const process of isolated.reverse()) await stopChild(process);
    }
  }
  if (mac) {
    const saved = await checkMac(app, fixture);
    if (checkVersions) {
      const profile = join(fixture.home, "profile.json");
      const before = await fingerprint(profile);
      for (const step of ["previous", "upgrade", "rollback"]) {
        await afterShutdown(fixture.gateway);
        await checkMac(await prepare(step !== "upgrade"), fixture, saved);
        if (before !== (await fingerprint(profile)))
          throw new Error(`Mac profile changed on ${step}.`);
        console.log(`Verified Mac ${step} profile and account gateway session.`);
      }
    }
  } else await checkWebview(app, fixture);
  if (peerFailure) throw Error("An isolated API check failed.");
  if (lifetimeFailure) throw lifetimeFailure;
  if (profileFailure) throw Error("One or more installed profile checks did not complete.");
} catch (error) {
  const log = join(folder, "Private account with spaces", "tauri.log");
  const entries = await readFile(log, "utf8").catch(() => "");
  const names = entries.split("\n").flatMap((s) => {
    try {
      const { event: name, detail } = JSON.parse(s);
      if (name === "desktop.host.exited" && Number.isInteger(JSON.parse(detail)?.code))
        return [`desktop.host.exited (${Number(JSON.parse(detail).code)})`];
      return typeof name === "string" && /^desktop\.[a-z_.]+$/.test(name) ? [name] : [];
    } catch {
      return [];
    }
  });
  console.error("Desktop startup events (names only)", [...new Set(names)].slice(-24));
  throw error;
} finally {
  for (const child of owned.reverse()) await stopChild(child);
  if (installed && !mac) {
    if (windows) await run([join(destination, "uninstall.exe"), "/S"], dirname(destination));
    else await run(["sudo", "apt-get", "remove", "-y", "ngertiin"], folder);
  }
  await rm(folder, { recursive: true, force: true, maxRetries: 6, retryDelay: 500 });
}
