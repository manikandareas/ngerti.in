// Use the workspace client's real project stream and require a rendered
// frame, matching page text, a control handoff and an explicit withdrawal.
import { openProjectBrowser } from "../../../web/src/workspace-runtime-streams.ts";

window.testPreview = async (teamId, { sid, binding }, url) => {
  const socket = openProjectBrowser(teamId, sid, binding, crypto.randomUUID(), "task");
  const send = (input) => socket.send(JSON.stringify(input));
  let closed = false;
  let stage = "connect";
  const events = [];
  socket.onclose = () => {
    closed = true;
  };
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.type !== "activity" && events.length < 60) events.push(msg);
  };
  const wait = async (step, matches) => {
    stage = step;
    for (let n = 0; n < 100; n++) {
      const event = events.findIndex(matches);
      if (event !== -1) return events.splice(0, event + 1).at(-1);
      if (closed) throw Error();
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    throw Error();
  };
  try {
    await wait(stage, (msg) => msg.type === "ready");
    send({ type: "navigate", url });
    const timer = setInterval(() => {
      if (!closed) send({ type: "capture" });
    }, 360);
    try {
      const frame = await wait(
        "frame",
        (msg) => msg.type === "frame" && msg.url === url && msg.image,
      );
      if (frame.sensitive || frame.agent || !frame.image.startsWith("/9j/")) throw Error();
    } finally {
      clearInterval(timer);
    }
    send({ type: "find", query: "Task build", previous: false });
    await wait("rendered text", (msg) => msg.type === "found" && msg.found);
    const { deviceId } = await window.ngertiinDesktop.localRuntime("status");
    if (!deviceId || binding.computer.deviceId !== deviceId) throw Error();
    const select = async (deviceIds) => {
      stage = deviceIds.length ? "select Computer" : "remove Computer";
      const result = await window.api.agentUpdateConversationCredentials({
        sessionId: sid,
        teamId,
        credentialAccess: { deviceIds },
      });
      if (JSON.stringify(result.credentialAccess?.deviceIds) !== JSON.stringify(deviceIds))
        throw Error();
    };
    await select([]);
    send({ type: "handoff", agent: true });
    const refused = await wait(
      "refusal without permission",
      (msg) => msg.type === "control" || msg.type === "error",
    );
    if (refused.type !== "error" || !refused.message.includes("Select this Computer"))
      throw Error();
    await select([deviceId]);
    for (const agent of [true, false]) {
      send({ type: "handoff", agent });
      await wait(
        agent ? "handoff" : "take back",
        (msg) => msg.type === "control" && msg.agent === agent,
      );
    }
    send({ type: "handoff", agent: true });
    await wait("second handoff", (msg) => msg.type === "control" && msg.agent);
    await select([]);
    await wait("permission withdrawal", (msg) => msg.type === "control" && !msg.agent);
    return "verified";
  } catch {
    return stage;
  } finally {
    if (socket.readyState === WebSocket.OPEN) send({ type: "end" });
    socket.close();
  }
};
