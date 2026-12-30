// ACP over stdio, through the installed adapters. Keep vendor diagnostics,
// message contents, and generated keys out of process arguments and CI logs.
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

import { verifyDecision } from "./provider-approval.mjs";

const windows = process.platform === "win32";
async function waitFor(test, ms) {
  const deadline = Date.now() + ms;
  do {
    if (test()) return;
    await delay(100);
  } while (Date.now() < deadline);
  throw Error();
}

export async function exerciseSession({ launch, env, context, modelServer, step }, previous) {
  const child = spawn(process.execPath, [launch.adapter.entry], {
    env,
    cwd: launch.workspace,
    windowsHide: true,
    detached: !windows,
    stdio: ["pipe", "pipe", "ignore"],
  });
  child.stdin.on("error", () => {});
  let response = "",
    next = 0;
  let decision, sessionId;
  const pending = new Map();
  const lines = createInterface({ input: child.stdout });
  const end = () => {
    for (const pair of pending.values()) pair.reject(Error());
  };
  child.on("exit", end);
  child.on("error", end);
  const send = (msg) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
  lines.on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (
      msg.method === "session/update" &&
      msg.params?.update?.sessionUpdate === "agent_message_chunk"
    )
      response += msg.params.update.content?.text ?? "";
    if (msg.method === "session/request_permission") {
      let outcome = { outcome: "cancelled" };
      if (decision && modelServer.asking && msg.params?.sessionId === sessionId) {
        decision.count += 1;
        const kind = decision.allow ? "allow_once" : "reject_once";
        const pick = msg.params.options?.find((o) => o.kind === kind);
        if (pick && decision.count === 1) {
          outcome = { outcome: "selected", optionId: pick.optionId };
          decision.responded = true;
        }
      }
      send({ id: msg.id, result: { outcome } });
      return;
    }
    if (msg.method && msg.id != null) {
      send({ id: msg.id, error: { code: -32601, message: "Unsupported request." } });
      return;
    }
    const pair = pending.get(msg.id);
    if (!pair) return;
    pending.delete(msg.id);
    if (msg.error) {
      // Do not expose vendor messages, arguments, paths or API keys.
      const detail = String(msg.error.message ?? "");
      const reason = detail.includes("could not complete the turn")
        ? "turn failure"
        : detail.includes("outcome of this Muse Code turn")
          ? "interrupted"
          : detail.includes("verify the selected model")
            ? "model check"
            : detail.includes("requires text input")
              ? "input"
              : "RPC error";
      const tags = [
        "invalidParams",
        "commandRejected",
        "sessionNotLoaded",
        "internal",
        "sessionInUse",
        "capabilityRequired",
        "experimentalRequired",
      ];
      const tag = tags.find((t) => msg.error.data?.kind === t);
      console.error("Adapter request stage", reason, tag ?? "unclassified");
      pair.reject(Error());
    } else pair.resolve(msg.result);
  });
  async function request(method, params) {
    const id = ++next;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        timer = setTimeout(() => reject(Error()), 45000);
        send({ id, method, params });
      });
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  }

  try {
    step("initialize");
    const init = await request("initialize", {
      protocolVersion: 1,
      clientInfo: { name: "ngertiin", version: "1.0.0" },
      clientCapabilities: {},
    });
    if (!init.agentCapabilities?.loadSession) throw Error();
    step(previous ? "load session" : "new session");
    const params = {
      cwd: launch.workspace,
      mcpServers: [],
      _meta: { "ai.ngertiin/session": { env: context } },
    };
    if (previous) params.sessionId = previous;
    const opened = await request(previous ? "session/load" : "session/new", params);
    sessionId = opened.sessionId ?? previous;
    if (!sessionId || (previous && sessionId !== previous)) throw Error();
    const prompt = (text) =>
      request("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
    async function turn(kind) {
      step(kind);
      response = "";
      const text = modelServer.prepare(kind);
      const result = await prompt(text);
      step("turn termination");
      if (result.stopReason !== "end_turn") throw Error();
      step("model content");
      if (!response.includes("offline-verified")) throw Error();
      step("model, key and attachment");
      modelServer.verify();
    }
    await turn(previous ? "resumed" : "first");
    if (previous) return sessionId;
    if (context.NGERTIIN_LLM_PROXY_URL) {
      modelServer.rotate();
      await turn("rotated");
    }
    for (const allow of [false, true]) {
      step(allow ? "ask once" : "ask to deny");
      verifyDecision(launch.workspace, false);
      decision = { allow, count: 0, responded: false };
      await prompt(modelServer.prepare(allow ? "allow" : "deny"));
      if (decision.count !== 1 || !decision.responded) {
        const phase = allow ? "allow" : "deny";
        step(
          `${phase} permission: action=${modelServer.asking}, requests=${decision.count}, selected=${decision.responded}`,
        );
        throw Error();
      }
      decision = undefined;
      step(allow ? "approved file" : "denied file");
      verifyDecision(launch.workspace, allow);
    }
    // Keep the model request open and require cancellation to reach the
    // real provider HTTP client before trusting the native stop response.
    step("pending request");
    const stopped = prompt(modelServer.prepare("pending")).catch(() => null);
    await waitFor(() => modelServer.pending, 35000);
    step("cancel");
    send({ method: "session/cancel", params: { sessionId } });
    const result = await stopped;
    if (result?.stopReason !== "cancelled") throw Error();
    step("close request");
    await waitFor(() => modelServer.closed, 10000);
    step("cancelled attachment");
    modelServer.verify();
    return sessionId;
  } finally {
    child.stdin.end();
    lines.close();
    if (child.pid) {
      if (child.exitCode == null && child.signalCode == null)
        await Promise.race([
          once(child, "exit").catch(() => {}),
          delay(1800, undefined, { ref: false }),
        ]);
      if (windows) {
        if (child.exitCode == null && child.signalCode == null)
          spawnSync(
            join(env.SystemRoot, "System32", "taskkill.exe"),
            ["/f", "/t", "/pid", String(child.pid)],
            { windowsHide: true, stdio: "ignore", timeout: 6000 },
          );
      } else {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {}
      }
    }
  }
}
