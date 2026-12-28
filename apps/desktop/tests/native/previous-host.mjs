// The original Windows-unaware tunnel implementation, connected to today's
// server. The device is disposable and has no executable command handler.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { RuntimeTunnelClient } from "../../../../previous-api/apps/web/host/main/local-runtime/tunnel-client.ts";
import {
  issueDeviceJoinToken,
  redeemDeviceJoinToken,
} from "../../../server/src/lib/agent/devices/join-tokens.ts";
import { runtimePresenceStore } from "../../../server/src/lib/agent/devices/local-runtime/presence.ts";
import { deleteAgentDevice } from "../../../server/src/lib/agent/devices/store.ts";
import { createProject } from "../../../server/src/lib/agent/projects/store.ts";

export async function verifyPreviousHost({ userId, teamId }, report) {
  if (process.env.NGERTIIN_TEST_TUNNEL !== "1" || process.env.MONGODB_DB !== "desktop_candidate")
    throw Error("This probe requires an isolated desktop API.");
  const ticket = await issueDeviceJoinToken(userId, { expiresInSec: 60 });
  const host = await redeemDeviceJoinToken(ticket.token, {
    label: "Previous Windows transport",
    platform: "win32",
    mode: "full_runtime",
  });
  if (!host || host.userId !== userId) throw Error();
  const { deviceId } = host;
  const url = `wss://127.0.0.1:${Number(process.env.PORT)}/agent/devices/${deviceId}/runtime-tunnel`;
  const ca = await readFile(join(process.env.HOME, "ca.pem"));
  let requests = 0;
  const tunnel = new RuntimeTunnelClient({
    connectBackend: () =>
      new WebSocket(url, {
        headers: {
          authorization: `Bearer ${host.credential}`,
          "x-atlas-client": "ngertiin-cli/dev",
        },
        tls: { ca },
      }),
    connectRuntime: () => null,
    connectExec: () => {
      requests++;
      return null;
    },
    status: () => ({ agents: {} }),
  });
  try {
    report("previous-connection");
    tunnel.start();
    for (let n = 0; n < 100; n++) {
      const status = (await runtimePresenceStore().get(userId, deviceId))?.status;
      if (status?.mode === "full_runtime" && status.localExec && !status.projectProtocol) {
        report("previous-refusal");
        const refused = await createProject(
          { ownerId: userId, teamId },
          {
            deviceId,
            rootPath: "C:\\Previous Project",
            name: "Previous",
          },
        ).then(
          () => false,
          (e) => e.status === 409 && e.code === "project_computer_unsupported",
        );
        if (!refused || requests) throw Error();
        return;
      }
      await Bun.sleep(100);
    }
    throw Error("Previous transport did not register.");
  } finally {
    tunnel.stop();
    await deleteAgentDevice(userId, deviceId);
  }
}
