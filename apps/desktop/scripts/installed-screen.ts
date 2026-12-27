import { join } from "node:path";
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
  execute: Execute,
  runAsync: Execute,
) {
  // This flag is set only for a disposable runner desktop or isolated Xvfb.
  if (process.env.NGERTIIN_TEST_DISPLAY !== "1") return;
  const fixture = join(desktop, "tests/native");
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
    for (const next of ["human", "agent"]) {
      await execute("window.installedDisplay.control(arguments[0]);", next);
      await until("exclusive desktop handoff", () => check(`state?.control==='${next}'`), 8000);
    }
    console.log(
      "The installed personal screen decoded live Tight JPEG frames and confirmed takeover and handback.",
    );
    if (!h264)
      throw new Error(
        "Check the system H.264 WebCodecs decoder for compatibility with Mac desktops.",
      );
  } finally {
    await execute(
      `document.getElementById("motion-proof")?.remove();window.installedDisplay.close();`,
    );
  }
}
