import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { until } from "./installed-fixture";
import { desktop, run } from "./toolchain";

type UI = {
  runAsync: (script: string, ...args: unknown[]) => Promise<unknown>;
  evaluate: (script: string, ...args: unknown[]) => Promise<unknown>;
};

export async function linuxShell(folder: string, owned: Bun.Subprocess[]) {
  if (process.platform !== "linux" || process.env.NGERTIIN_TEST_SHELL !== "1") return;
  const cwd = join(folder, "shell");
  await mkdir(cwd, { mode: 0o700 });
  const child = Bun.spawn(["/usr/bin/python3", join(desktop, "tests/native/linux-shell.py")], {
    cwd,
    stdout: "ignore",
    stderr: "ignore",
  });
  owned.push(child);
  const wait = (file: string) =>
    until(
      `desktop service ${file}`,
      async () => {
        if (child.exitCode !== null) throw Error("The disposable session bus service exited.");
        return Bun.file(join(cwd, file)).exists();
      },
      15000,
    );
  await wait("ready");

  return async (ui: UI, teamId: string) => {
    await ui.runAsync(
      `
      const desktop = window.ngertiinDesktop;
      await desktop.trayScope(arguments[0]);
      window.testShell = { events: [], stop: desktop.onVisibility(v => window.testVisibility = v) };
      window.addEventListener("ngertiin:tray-action", ({detail}) => {
        window.testShell.events.push(detail.action);
      }, {once:true});
    `,
      teamId,
    );
    await wait("observing");
    const visible = async (expected: boolean) =>
      until(
        "native window visibility",
        async () => (await ui.evaluate("return window.testVisibility")) === expected,
        8000,
      );
    await visible(true);
    await writeFile(join(cwd, "lock"), "");
    await visible(false);
    await unlink(join(cwd, "lock"));
    await visible(true);
    for (const name of ["open", "dismiss", "stale"]) {
      const result = await ui.runAsync(
        `
        const desktop = window.ngertiinDesktop;
        if (await desktop.notificationPermission(true)!=="granted") return false;
        const [title] = arguments;
        const report = action => () => window.testShell.events.push(title+"-"+action);
        desktop.showNotification(title, "Desktop & <sample>", report("open"), report("closed"), report("failed"));
        return true;
      `,
        name,
      );
      if (!result) throw Error("The test session did not offer notification actions.");
      await wait(`shown-${name}`);
    }
    await wait("closed-open");
    await ui.runAsync("await window.ngertiinDesktop.trayScope(null)");
    await wait("closed-stale");
    await ui.runAsync("await window.ngertiinDesktop.trayScope(arguments[0])", teamId);
    await wait("registered");
    await writeFile(join(cwd, "board"), "");
    try {
      await wait("clicked");
    } catch {
      console.log(
        "Native shell stages",
        (await readdir(cwd)).filter((n) => /^[a-z-]+$/.test(n)),
      );
      throw Error("The tray did not expose the connected Board action.");
    }
    await until(
      "the tray to open the signed-in Board",
      async () =>
        !!(await ui.evaluate(`
      return [...document.querySelectorAll("button")].some(el=>el.ariaLabel==="New ticket in Todo" || el.title==="New ticket in Todo");
    `)),
      15000,
    );
    if (
      !(await ui.evaluate(`
      const {events,stop} = window.testShell;
      stop();
      delete window.testShell;
      return events.sort().join(",")==="dismiss-closed,open-board,open-open";
    `))
    )
      throw Error("The native shell delivered a missing, stale or duplicate action.");
    console.log(
      "Verified tray click, Board, notification actions, scope cleanup and lock signals on a private test bus.",
    );
  };
}

export async function windowsShell(app: string, ui: UI, teamId: string) {
  if (process.platform !== "win32" || process.env.NGERTIIN_TEST_DISPLAY !== "1") return;
  await ui.runAsync(
    `
    const desktop = window.ngertiinDesktop;
    await desktop.trayScope(arguments[0]);
    const events = [];
    const stop = desktop.onVisibility(visible => events.push(Number(visible)));
    window.testWindow = {events, stop};
  `,
    teamId,
  );
  try {
    await run(
      [
        "powershell.exe",
        "-NoProfile",
        "-NonInteractive",
        "-File",
        join(desktop, "tests/native/windows-shell.ps1"),
        app,
      ],
      desktop,
    );
    await until(
      "the complete visibility sequence",
      async () => (await ui.evaluate("return window.testWindow.events.join('')")) === "101010101",
      6000,
    );
  } finally {
    const events = await ui.evaluate(`
      const { events, stop } = window.testWindow;
      stop();
      delete window.testWindow;
      return events.filter(value => value===1 || value===0).slice(0,20).join("");
    `);
    console.log(
      "Windows minimize, restore and simulated lock, power and connection events",
      events,
    );
  }
  const result = await ui.runAsync(
    `
    const desktop = window.ngertiinDesktop;
    const permission = await desktop.notificationPermission(false);
    if (permission !== "granted") return permission;
    // Observe the actual WinRT receipt. No fixture replaces the OS service.
    const request = window.fetch;
    let receipt;
    const accepted = new Promise(resolve => receipt = resolve);
    let notice;
    let stale = false;
    window.fetch = async (...args) => {
      const response = await request(...args);
      if (args[0] === "/_workspace/desktop-notifications" && JSON.parse(args[1].body).action === "show") {
        receipt(response.ok ? await response.clone().json() : "rejected");
      }
      return response;
    };
    try {
      notice = desktop.showNotification("Desktop sample","One & <two>",() => stale=true,
        () => {},() => receipt("failed"));
      const state = await Promise.race([accepted,new Promise(resolve=>setTimeout(()=>resolve("timeout"),9500))]);
      await desktop.trayScope(null);
      await desktop.trayScope(arguments[0]);
      return stale ? "stale" : state;
    } finally {
      window.fetch = request;
      notice?.close();
    }
  `,
    teamId,
  );
  if (result === "unsupported" || result === "denied") {
    console.log("Windows notification service blocked by the runner", result);
    return;
  }
  if (result !== "accepted") throw Error("Installed notifications failed at Windows receipt.");
  console.log("Verified Windows toast receipt and cleared the workspace scope.");
}
