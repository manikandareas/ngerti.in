import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { until } from "./installed-fixture";
import { desktop } from "./toolchain";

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
