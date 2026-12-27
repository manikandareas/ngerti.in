// Built into a disposable CLI in the test profile only. Exercise OpenAB's
// packaged OpenCode ACP shim without any provider credentials or network.
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
if (args[0] === "--version") {
  console.log("2.0.0");
  process.exit(0);
}
if (args[0] === "auth" && args[1] === "list") {
  console.log(
    JSON.stringify([{ name: "Installed offline fixture", connections: [{ name: "Synthetic" }] }]),
  );
  process.exit(0);
}
if (args[0] !== "acp") process.exit(2);
const send = (body) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...body })}\n`);
const respond = (id, result) => send({ id, result });
const text = (sessionId, content) =>
  send({
    method: "session/update",
    params: {
      sessionId,
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: content } },
    },
  });
const models = {
  currentModelId: "fixture/offline",
  availableModels: [{ modelId: "fixture/offline", name: "Offline fixture" }],
};
const sessions = new Set();
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") {
    respond(id, {
      protocolVersion: 1,
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: { image: true, embeddedContext: true },
        sessionCapabilities: { resume: {} },
      },
      agentInfo: { name: "offline-fixture", version: "1" },
      authMethods: [],
    });
  } else if (["session/new", "session/load", "session/resume"].includes(method)) {
    const sessionId = params.sessionId ?? randomUUID();
    sessions.add(sessionId);
    respond(id, { sessionId, models });
  } else if (method === "session/prompt" && sessions.has(params.sessionId)) {
    text(params.sessionId, "Installed fixture ");
    await new Promise((resolve) => setTimeout(resolve, 125));
    text(params.sessionId, "completed.");
    respond(id, { stopReason: "end_turn" });
  } else if (id !== undefined) {
    send({ id, error: { code: -32601, message: "Unsupported offline request." } });
  }
}
