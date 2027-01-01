// Hosted by the disposable API process only, never part of a server build.
// Exercise the existing owner checks, subscription, VNC transport and lease.
// The Box lifecycle is simulated. A Linux runner uses an actual private Xvnc.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withDesktopRequests } from "../../../web/host/main/local-runtime/desktop-pool.ts";
import { RuntimeTunnelClient } from "../../../web/host/main/local-runtime/tunnel-client.ts";
import { VncStream } from "../../../web/host/main/local-runtime/vnc-stream.ts";
import { syntheticSource } from "./box-source.mjs";

let active;
const devices = "../../../server/src/lib/agent/devices/";
const checked = (value) => {
  if (!value) throw Error("Invalid Box test result.");
  return value;
};

export async function remoteBox({ userId, teamId, step, coldStart }, report) {
  checked(
    process.env.NGERTIIN_TEST_TUNNEL === "1" && process.env.MONGODB_DB === "desktop_candidate",
  );
  const home = checked(process.env.HOME);
  const pool = join(home, "test-box");
  const display = 7;
  const control = join(pool, "7.xdg/instabox-control");
  const store = await import(`${devices}store.ts`);
  checked(await store.isActiveTeamMember(userId, teamId));
  if (step !== "box-start") {
    checked(active && userId === active.userId && teamId === active.teamId);
    report("box-control");
    if (step === "box-control") {
      checked((await readFile(control, "utf8")).startsWith(`human ${userId} `));
      if (active.synthetic) checked(active.synthetic.pointed());
      return;
    }
    checked(step === "box-close");
    const current = active;
    active = undefined;
    try {
      for (let i = 0; i < 50; i++) {
        if ((await readFile(control, "utf8")) === "agent\n") return;
        await Bun.sleep(100);
      }
      throw Error("Input was not released on close.");
    } finally {
      current.tunnel.stop();
      current.synthetic?.close();
      await store.deleteAgentDevice(userId, current.deviceId);
    }
  }
  checked(!active);
  report("box-setup");
  const { issueDeviceJoinToken, redeemDeviceJoinToken } = await import(`${devices}join-tokens.ts`);
  const { runtimePresenceStore } = await import(`${devices}local-runtime/presence.ts`);
  const deviceId = randomUUID();
  const identity = { deviceId, label: "Disposable Box", platform: "linux", mode: "full_runtime" };
  await store.insertBoxAgentDevice(userId, {
    ...identity,
    allowLocalExec: false,
    box: { teamId, provider: "instabox" },
  });
  const ticket = await issueDeviceJoinToken(userId, { deviceId, expiresInSec: 60 });
  const host = checked(await redeemDeviceJoinToken(ticket.token, identity));
  checked(host.box && host.deviceId === deviceId && host.userId === userId);

  const { runtimeDesktopSessionId } = await import(
    `${devices}../../claude-code-preview/runtime-desktop.ts`
  );
  const sessionId = runtimeDesktopSessionId({ userId, deviceId });
  await mkdir(join(pool, "7.xdg"), { recursive: true, mode: 0o700 });
  await writeFile(join(pool, "7.lock"), JSON.stringify({ sessionId }), { flag: "wx", mode: 0o600 });
  const source =
    process.platform === "win32"
      ? `\\\\.\\pipe\\ngertiin-rfb-${randomUUID()}`
      : join(home, "display.sock");
  const synthetic =
    process.platform === "win32" || process.env.NGERTIIN_TEST_BOX === "synthetic"
      ? await syntheticSource(source)
      : null;
  report("box-link");
  let published = !coldStart;
  let opening = false;
  const address = `wss://127.0.0.1:${Number(process.env.PORT)}/agent/devices/${deviceId}/runtime-tunnel`;
  const ca = await readFile(join(home, "ca.pem"));
  const tunnel = new RuntimeTunnelClient({
    connectBackend: () =>
      new WebSocket(address, {
        headers: {
          authorization: `Bearer ${host.credential}`,
          "x-atlas-client": "ngertiin-cli/dev",
        },
        tls: { ca },
      }),
    connectRuntime: () => null,
    connectVnc: () => new VncStream(pool, () => source),
    instances: withDesktopRequests(async (requested) => {
      checked(requested === sessionId);
      if (!published) {
        // Match the host's watcher delay and reject a replay of the open request.
        checked(!opening);
        opening = true;
        setTimeout(() => {
          published = true;
          tunnel.sendStatus();
        }, 300);
      }
      return display;
    }),
    status: () => ({
      agents: {},
      desktopOpen: true,
      desktopInputLease: true,
      desktops: published ? [{ display, sessionId }] : [],
    }),
  });
  active = { userId, teamId, deviceId, tunnel, synthetic };
  tunnel.start();
  for (let i = 0; i < 100; i++) {
    if ((await runtimePresenceStore().get(userId, deviceId))?.status.desktopOpen) return;
    await Bun.sleep(100);
  }
  throw Error("The test Box did not register.");
}
