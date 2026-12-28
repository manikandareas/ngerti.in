import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { watchCapture } from "./installed-capture";
import { until } from "./installed-fixture";
import { desktop, run } from "./toolchain";

type Execute = (script: string, ...args: unknown[]) => Promise<unknown>;

export async function viewerScript() {
  const fixture = join(desktop, "tests/native");
  const result = await Bun.build({
    entrypoints: [join(fixture, "viewer.mjs")],
    target: "browser",
    format: "esm",
    minify: true,
  });
  if (!result.success || result.outputs.length !== 1)
    throw new Error("Could not bundle the test viewer.");
  return result.outputs[0].text();
}

export async function installedScreen(
  app: string,
  teamId: string,
  home: string,
  execute: Execute,
  runAsync: Execute,
) {
  // This flag is set only for a disposable runner desktop or isolated Xvfb.
  if (process.env.NGERTIIN_TEST_DISPLAY !== "1") return;
  const fixture = join(desktop, "tests/native");
  const capture = watchCapture(app, home);
  const bundle = await viewerScript();
  const h264 = await runAsync(`${bundle}
    return await window.installedDisplay.decode();`);
  console.log("Decoded two synthetic Open H.264 rectangles in noVNC", h264 === true);
  await until(
    "the personal display to become available",
    async () => runAsync("return await window.installedDisplay.open(arguments[0])", teamId),
    45000,
  );
  try {
    const windows = process.platform === "win32";
    const answer = windows
      ? [
          "powershell.exe",
          "-NoProfile",
          "-NonInteractive",
          "-File",
          join(fixture, "allow-screen.ps1"),
          app,
        ]
      : ["bash", join(fixture, "allow-screen.sh"), app];
    await run(answer, fixture);
    const check = async (predicate: string) => {
      const result = (await execute(`
       const state = window.installedDisplay?.state();
       if (!state) return { missing: true };
       const {failed, closed, updates, picture} = state;
       return {failed, closed, updates, picture, ready: !!(${predicate})};`)) as {
        missing?: boolean;
        failed?: boolean;
        closed?: boolean;
        updates: number;
        picture: boolean;
        ready: boolean;
      };
      if (result.missing) throw new Error("Lost the test viewer window.");
      if (result.failed || result.closed)
        throw new Error(
          `Screen ended (timeout=${!!result.failed}, closed=${result.closed}, picture=${result.picture}, updates=${result.updates}).`,
        );
      return result.ready;
    };
    await until("a decoded personal desktop in noVNC", () => check("state?.picture"), 25000);
    capture.first();
    if (!(await check("state.control === 'agent'"))) throw Error("Expected a read-only viewer.");
    const before = await execute("return window.installedDisplay.marker();");
    console.log("Observed the first frame in the installed viewer.");
    // Change actual pixels and wait for new RFB messages without copying
    // any part of the screen, transcript or authentication into a test log.
    await execute(`
      const patch=document.createElement("div");
      patch.id="motion-proof";
      patch.style.cssText="position:fixed;top:5px;left:5px;width:124px;height:124px;background:magenta;z-index:50000";
      document.body.appendChild(patch);`);
    await until("a second framebuffer update", () =>
      check(`window.installedDisplay.marker()>${Number(before) + 8}`),
    );
    console.log("Observed the display change in the installed viewer.");
    await capture.exercise(runAsync);
    for (const next of ["human", "agent"]) {
      await execute("window.installedDisplay.control(arguments[0]);", next);
      await until("exclusive desktop handoff", () => check(`state?.control==='${next}'`), 8000);
    }
    console.log(
      "The installed personal screen decoded live Tight JPEG frames and confirmed takeover and handback.",
    );
    const status = await runAsync("return (await window.ngertiinDesktop.controlStatus()).shortcut");
    if (status !== "Ctrl+Shift+F9")
      throw Error("Installed display failed at shortcut registration.");
    if (
      !(await runAsync(
        `
      window.otherViewer=window.installedDisplay.another();
      return await window.otherViewer.open(arguments[0]);`,
        teamId,
      ))
    )
      throw Error("Installed display failed at second viewer.");
    await run(answer, fixture);
    const second = (test: string) => check(`window.otherViewer.state().picture && (${test})`);
    await until(
      "a second read-only viewer",
      () => second("window.otherViewer.state().control==='agent'"),
      25000,
    );
    await execute("window.installedDisplay.control('human')");
    await until("first viewer control", () => check("state.control==='human'"), 8000);
    await execute("window.otherViewer.control('human')");
    await until(
      "second viewer refused",
      () => second("window.otherViewer.state().control==='busy' && state.control==='human'"),
      8000,
    );
    await execute("window.installedDisplay.control('agent')");
    await until("first viewer release", () => check("state.control==='agent'"), 8000);
    await execute("window.otherViewer.control('human')");
    await until(
      "second viewer control",
      () => second("window.otherViewer.state().control==='human'"),
      8000,
    );
    console.log("Verified exclusive control and handoff between two live viewers.");
    const observed = async () => {
      const events = await readFile(join(home, "tauri.log"), "utf8");
      return events.split("\n").filter((line) => {
        if (!line.includes("desktop.cua.panic_stop")) return false;
        try {
          const item = JSON.parse(line);
          return (
            item.event === "desktop.cua.panic_stop" && JSON.parse(item.detail).was_active === true
          );
        } catch {
          return false;
        }
      }).length;
    };
    const initial = await observed();
    await run(
      windows
        ? [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-STA",
            "-File",
            join(fixture, "stop-screen.ps1"),
          ]
        : ["bash", join(fixture, "stop-screen.sh")],
      fixture,
    );
    await until(
      "the registered stop from a different foreground window",
      async () => (await observed()) === initial + 1,
      6000,
    );
    await until(
      "both stopped viewers",
      async () =>
        Boolean(
          await execute(
            `return window.installedDisplay.state().closed && window.otherViewer.state().closed`,
          ),
        ),
      12000,
    );
    console.log("Verified the registered stop outside the app closed both viewers.");
    await capture.released();
    // The last viewer held input before Stop. A fresh connection must ask
    // again and must start without that lease, even for the same owner.
    await execute(
      "window.otherViewer.close();window.otherViewer=window.installedDisplay.another();",
    );
    if (!(await runAsync("return await window.otherViewer.open(arguments[0]);", teamId)))
      throw Error("Could not reopen the personal display.");
    await run(answer, fixture);
    await until(
      "a new read-only display after local stop",
      async () =>
        Boolean(
          await execute(`const state=window.otherViewer.state();
        return state.picture && !state.closed && state.control==='agent';`),
        ),
      25000,
    );
    console.log("Verified fresh consent and a read-only display after local stop.");
    if (!h264)
      throw new Error(
        "Check the system H.264 WebCodecs decoder for compatibility with Mac desktops.",
      );
  } finally {
    await execute(
      `document.getElementById("motion-proof")?.remove();window.otherViewer?.close();delete window.otherViewer;window.installedDisplay.close();`,
    );
  }
}
