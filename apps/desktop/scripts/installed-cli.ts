// Two separate native hosts, each with its own disposable identity. Only the
// fixture account may issue or revoke the test CLI's regular join token.
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { stopChild, until } from "./installed-fixture";

import { prepareHome, writePrivate } from "./profile";

type Client = {
  runAsync: (script: string, ...args: unknown[]) => Promise<unknown>;
  success: (route: string, method: string, body?: object) => Promise<void>;
};

type Device = { deviceId: string; online: boolean; mode?: string };
const windows = process.platform === "win32";

export async function checkCli(
  client: Client,
  folder: string,
  runtime: string,
  home: string,
  origin: string,
) {
  const active: Bun.Subprocess[] = [];
  let enrolled: string | undefined;
  const devices = async () =>
    (await client.runAsync(`
    const result = await fetch("/_workspace/agent/devices", {headers:{"x-ngertiin-client":"workspace"}});
    return (await result.json()).devices.map(({deviceId,online,mode})=>({deviceId,online,mode}));
  `)) as Device[];
  const launch = (token?: string) => {
    const child = Bun.spawn(
      [join(runtime, windows ? "node.exe" : "node"), join(runtime, "host.mjs")],
      {
        cwd: folder,
        env: {
          HOME: folder,
          USERPROFILE: folder,
          TMPDIR: folder,
          TMP: folder,
          TEMP: folder,
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          PATH: windows
            ? join(process.env.SystemRoot ?? "C:\\Windows", "System32")
            : "/usr/bin:/bin",
          NGERTIIN_AGENT_HOME: home,
          NGERTIIN_API_URL: origin,
          NGERTIIN_LOCAL_RUNTIME_DIR: runtime,
          NODE_EXTRA_CA_CERTS: join(folder, "ca.pem"),
          ...(token ? { NGERTIIN_JOIN_TOKEN: token } : {}),
        },
        stdout: "ignore",
        stderr: "ignore",
      },
    );
    active.push(child);
    return child;
  };
  const status = () =>
    client.runAsync(
      `
      const state = await window.ngertiinDesktop.localRuntime("status");
      return {phase:state.phase, detected:state.cliConflict?.detected,
        cli:state.cliConflict?.cliDeviceId, desktop:state.deviceId, online:state.cliConflict?.cliRunning};
    `,
    ) as Promise<{
      phase: string;
      detected: boolean;
      cli: string;
      desktop: string;
      online: boolean;
    }>;
  const click = async (label: string, menu = false) => {
    await until(
      `the ${label} action`,
      async () =>
        client.runAsync(
          `
      const [name, menu] = arguments;
      const el = [...document.querySelectorAll(menu ? "[role=menuitem]" : "button,[role=radio]")].find(item =>
        item.getClientRects().length && !item.disabled && (menu
          ? [...item.children].some(child => child.textContent === name)
          : [item.ariaLabel, item.title, item.innerText.trim(), item.dataset.desktopMode].includes(name)));
      if (!el) return false;
      el.click();
      return true;
    `,
          label,
          menu,
        ),
      15000,
    );
  };
  try {
    const [desktop] = await devices();
    if (!desktop?.deviceId || desktop.online) throw Error("Expected a stopped test desktop.");
    const token = await client.runAsync(`
      const result = await fetch("/_workspace/agent/devices/join-tokens", {method:"POST",
        headers:{"x-ngertiin-client":"workspace","content-type":"application/json"},
        body:JSON.stringify({expiresInSec:300})});
      return result.ok && (await result.json()).token;
    `);
    if (!token || typeof token !== "string") throw Error("Test CLI could not enroll.");
    const first = launch(token);
    const cli = await until("a separate CLI device", async () => {
      if (first.exitCode !== null) throw Error("The CLI exited during enrollment.");
      return (await devices()).find((d) => d.online && d.deviceId !== desktop.deviceId);
    });
    enrolled = cli.deviceId;
    await click("Installed client · one@example.test");
    await click("Settings", true);
    await click("Computers");
    await click("Settings");
    // Opening Settings can render the last cached mode before its query
    // observes the Thin Client transition. Clicking an already checked
    // radio is a no-op, so wait for the same state in both views.
    const ready = () =>
      until("Thin client in Settings", async () =>
        client.runAsync(`
        return [...document.querySelectorAll("[role=radio][aria-checked=true]")].some(item =>
          item.getClientRects().length && item.dataset.desktopMode === "client_only");
      `),
      );
    await ready();
    await click("device_bridge");
    const conflict = () => {
      let previous = "";
      return until("the CLI warning in Settings", async () => {
        const state = await status();
        const progress = JSON.stringify({
          phase: state.phase,
          detected: !!state.detected,
          online: !!state.online,
          matchesCli: state.cli === cli.deviceId,
          matchesDesktop: state.desktop === desktop.deviceId,
        });
        if (progress !== previous) console.log("CLI collision", progress);
        previous = progress;
        return state.phase === "cli-conflict" ? state : null;
      });
    };
    const warning = await conflict();
    if (
      !warning.detected ||
      warning.phase !== "cli-conflict" ||
      !warning.online ||
      warning.cli !== cli.deviceId ||
      warning.desktop !== desktop.deviceId ||
      (await devices()).filter((d) => d.online).length !== 1
    )
      throw Error("The active CLI connection was not protected.");

    const resumed = launch();
    await until("same-device CLI supersession", async () => first.exitCode !== null);
    if (first.exitCode !== 0 || resumed.exitCode !== null)
      throw Error("The superseded CLI did not retire cleanly.");
    await click("Start Desktop too");
    await until("separate CLI and Desktop registrations", async () => {
      const current = await devices();
      return (
        current.length === 2 &&
        current.some((d) => d.deviceId === cli.deviceId && d.online && d.mode === "full_runtime") &&
        current.some((d) => d.deviceId === desktop.deviceId && d.online && d.mode === "bridge")
      );
    });
    const selected = `/agent/devices/${encodeURIComponent(cli.deviceId)}`;
    await client.success(selected, "DELETE");
    enrolled = undefined;
    await until("the revoked CLI to stop", async () => resumed.exitCode !== null);
    if (resumed.exitCode !== 78) throw Error("The revoked CLI did not confirm its stop.");
    const rejected = launch();
    await until("the CLI to refuse a revoked registration", async () => rejected.exitCode !== null);
    if (rejected.exitCode !== 78) throw Error("Revoked CLI was allowed to reconnect.");
    const remaining = await devices();
    if (
      remaining.length !== 1 ||
      remaining[0].deviceId !== desktop.deviceId ||
      !remaining[0].online
    )
      throw Error("CLI removal interfered with the desktop connection.");
    console.log(
      "Verified independent CLI identity, explicit startup, supersession, revocation and rejected rejoin.",
    );
    // Simulate the WebView's loss of connectivity. Local commands must
    // complete before the renderer receives an online event.
    await client.runAsync('window.dispatchEvent(new Event("offline")); return true;');
    try {
      await click("client_only");
      await until("Thin Client while offline", async () => (await status()).phase === "stopped");
      await ready();
      console.log("Verified Thin Client from Settings during a simulated offline event.");
    } finally {
      await client.runAsync('window.dispatchEvent(new Event("online")); return true;');
    }
    await rename(home, join(folder, "Revoked CLI"));
    const shared = join(prepareHome(home), "device-identity.json");
    writePrivate(shared, {
      deviceId: desktop.deviceId,
      label: "Shared test computer",
      createdAt: new Date().toISOString(),
    });
    await click("device_bridge");
    const blocked = await conflict();
    if (blocked.phase !== "cli-conflict" || blocked.cli !== blocked.desktop)
      throw Error("The legacy shared identity was not protected.");
    await click("Use Desktop (take over)");
    await until("the original Desktop after explicit takeover", async () => {
      const list = await devices();
      return list.length === 1 && list[0].deviceId === desktop.deviceId && list[0].online;
    });
    await rename(home, join(folder, "Retired test identity"));
    await click("Back to app");
    console.log("Verified shared-ID takeover from Settings without a duplicate registration.");
  } finally {
    for (const child of active.reverse()) await stopChild(child);
    if (enrolled) {
      // A failed collision check must not prevent account, upgrade and
      // rollback tests. Revoke only this fixture's own enrollment.
      await client.success(`/agent/devices/${encodeURIComponent(enrolled)}`, "DELETE");
      await rename(home, join(folder, "Failed CLI"));
    }
  }
}
