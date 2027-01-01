// Built into a disposable CLI in the test profile only. Exercise OpenAB's
// packaged OpenCode ACP shim without an external AI connection.

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
// Report only reached stages in this temporary test executable's directory.
function mark(stage) {
  if (/^opencode(?:\.exe)?$/.test(basename(process.execPath))) {
    writeFileSync(join(dirname(process.execPath), `.test-${stage}`), stage);
  }
}

if (args[0] === "--version") {
  mark("version");
  console.log("2.0.0");
  process.exit(0);
}
if (args[0] === "auth" && args[1] === "list") {
  mark("auth");
  console.log(
    JSON.stringify([{ name: "Installed offline fixture", connections: [{ name: "Synthetic" }] }]),
  );
  process.exit(0);
}
if (args[0] !== "acp") process.exit(2);
mark("acp");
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
const effort = new Map();
const levels = ["low", "medium", "high"];
function configOptions(sessionId) {
  return [
    {
      id: "model",
      name: "Model",
      type: "select",
      category: "model",
      currentValue: models.currentModelId,
      options: [{ value: models.currentModelId, name: "Offline fixture" }],
    },
    {
      id: "reasoning_effort",
      name: "Reasoning effort",
      type: "select",
      category: "thought_level",
      currentValue: effort.get(sessionId) ?? "medium",
      options: levels.map((value) => ({ value, name: value[0].toUpperCase() + value.slice(1) })),
    },
  ];
}
// Exercise the packaged stdio bridge. It owns authentication, including
// resolving the current credential. This fixture only issues fixed requests
// to the disposable workspace.
const tools = new Map();
async function callWorkspaceTool(sessionId, name, args, onResult) {
  const server = tools.get(sessionId);
  if (!server) return "no-bridge";
  const [bridge, address] = server.args ?? [];
  const url = new URL(address);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "127.0.0.1" ||
    !url.pathname.endsWith("/mcp-tools") ||
    server.args.length !== 2 ||
    !/^node(?:\.exe)?$/.test(basename(server.command)) ||
    bridge !== process.env.NGERTIIN_MCP_BRIDGE ||
    basename(bridge) !== "mcp-http-bridge.mjs"
  )
    return "wrong-bridge";
  const env = { ...process.env };
  for (const variable of server.env ?? []) {
    if (variable.name === "OPENAB_CREDENTIALS_DIR") env[variable.name] = variable.value;
  }
  const child = spawn(server.command, [bridge, address], {
    env,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const commands = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const deadline = setTimeout(() => child.kill(), name === "local_cua" ? 180000 : 10000);
  child.on("error", () => child.stdout.destroy());
  child.stdin.on("error", () => {});
  const call = async (id, method, params) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    const line = await commands.next();
    if (line.done) return null;
    const response = JSON.parse(line.value);
    if (response.id !== id || response.error || response.result?.isError) return null;
    return response.result;
  };
  try {
    const initialized = await call(1, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "fixture", version: "1" },
    });
    if (!initialized) return "no-initialization";
    const result = await call(2, "tools/call", { name, arguments: args });
    if (result) onResult?.(result);
    return result ? "ok" : "failed";
  } finally {
    clearTimeout(deadline);
    child.stdin.end();
    child.kill();
  }
}

async function runEditor(sessionId, prompt, action, chat) {
  // Only the disposable editor can be named. The server approval, local
  // consent, focus check and final verification still run normally.
  const app = process.platform === "win32" ? "ngertiin-test-editor.exe" : "ngertiin-test-editor";
  const native = action === "editor-type"
    ? { app, action: "type", text: "Project reviewed · 雪" }
    : { app, action: "click", button: "Apply" };
  const result = await callWorkspaceTool(sessionId, "local_cua", { native }).catch(() => "error");
  if (prompts.get(sessionId) !== prompt) return;
  const outcome = result === "ok" ? "updated the test editor." : "did not update the test editor.";
  if (chat) {
    const posted = await callWorkspaceTool(sessionId, "channel_post", {
      channelId: chat[2],
      label: "Report test result",
      text: "Installed fixture " + outcome,
    }).catch(() => "error");
    if (prompts.get(sessionId) !== prompt) return;
    complete(sessionId, posted === "ok" ? "posted." : "could not post.");
  } else complete(sessionId, outcome);
}

function attachmentMatches(prompt) {
  try {
    // OpenAB can also render an ACP resource link as a Markdown reference.
    const name = "Sample 雪.txt";
    const uri =
      prompt.find((p) => p.type === "resource_link" && p.name === name)?.uri ??
      prompt
        .flatMap((p) =>
          p.type === "text"
            ? [...p.text.matchAll(/\[Sample 雪\.txt\]\((file:\/\/\/[^\r\n]+?)\)/gu)].map(
                (m) => m[1],
              )
            : [],
        )
        .at(-1);
    if (!uri) return false;
    const root = realpathSync(
      join(process.env.NGERTIIN_RUNTIME_WORKSPACE, ".ngertiin-attachments"),
    );
    const actual = realpathSync(fileURLToPath(uri));
    const [batch, index, filename, ...extra] = relative(root, actual).split(sep);
    return (
      /^ngertiin-attachments-[\w-]+$/.test(batch) &&
      index === "0" &&
      filename === name &&
      !extra.length &&
      readFileSync(actual, "utf8") === "Attached from the composer · 日本."
    );
  } catch {
    return false;
  }
}

const sessions = new Set();
const resumed = new Set();
const prompts = new Map();
const waiting = new Map();
const end = (sessionId, stopReason) => {
  const prompt = prompts.get(sessionId);
  if (!prompt) return;
  clearTimeout(prompt.timer);
  prompts.delete(sessionId);
  waiting.delete(prompt.permission);
  respond(prompt.id, { stopReason });
};
const complete = (sessionId, message) => {
  text(sessionId, message);
  end(sessionId, "end_turn");
};
let request = 1000;
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result } = JSON.parse(line);
  if (!method && waiting.has(id)) {
    const sessionId = waiting.get(id);
    const allowed = result?.outcome?.outcome === "selected" && result.outcome.optionId === "once";
    complete(sessionId, allowed ? "Action allowed." : "Action denied.");
    continue;
  }
  if (method === "initialize") {
    mark("init");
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
    mark("session");
    const sessionId = params.sessionId ?? randomUUID();
    if (method !== "session/new") resumed.add(sessionId);
    tools.set(
      sessionId,
      params.mcpServers?.find((server) => server.name === "ngertiin-tools"),
    );
    sessions.add(sessionId);
    respond(id, {
      sessionId,
      models,
      configOptions: configOptions(sessionId),
    });
  } else if (method === "session/set_config_option" && sessions.has(params.sessionId)) {
    if (params.configId === "reasoning_effort" && levels.includes(params.value)) {
      effort.set(params.sessionId, params.value);
      respond(id, { configOptions: configOptions(params.sessionId) });
    } else if (params.configId === "model" && params.value === models.currentModelId) {
      respond(id, { configOptions: configOptions(params.sessionId) });
    } else {
      send({ id, error: { code: -32602, message: "Unknown fixture selection." } });
    }
  } else if (method === "session/prompt" && sessions.has(params.sessionId)) {
    mark("prompt");
    const sessionId = params.sessionId;
    const payload =
      params.prompt
        ?.filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n") ?? "";
    const action = [
      ...payload.matchAll(
        /\bdesktop-test-(pause|permission|resume|normal|file|goal|scroll|preview|artifact|question|memory|routine|editor-type|editor-click)\b/g,
      ),
    ].at(-1)?.[1];
    const prompt = { id, permission: ++request };
    prompts.set(sessionId, prompt);
    text(sessionId, "Installed fixture ");
    const chat = [...payload.matchAll(/desktop-test-(group|direct)-([0-9a-f-]{36})/g)].at(-1);
    if (action === "file") {
      complete(
        sessionId,
        attachmentMatches(params.prompt) ? "verified attachment." : "missing attachment.",
      );
    } else if (action === "editor-type" || action === "editor-click") {
      void runEditor(sessionId, prompt, action, chat);
    } else if (action === "artifact") {
      const artifact = {
        label: "Show the local review",
        artifactId: "review",
        title: "Review notes",
        kind: "html",
        content: `<!doctype html><style>body{font:18px system-ui;padding:24px}
            button,input{font:inherit;padding:8px}</style>
          <h1>Review · 雪</h1><p id="scope">Checking isolation…</p>
          <input id="review" placeholder="Add a note"><button id="apply">Apply</button>
          <p id="result"></p><a href="#end">Last note</a>
          <div style="height:100vh"></div><p id="end">Last note</p>
          <script>
            const node = id => document.getElementById(id);
            node('apply').onclick = () => { node('result').textContent = node('review').value };
            const exposed = [];
            if (origin !== 'null') exposed.push('origin');
            if (window.ipc || window.webkit?.messageHandlers?.ipc || window.ngertiinDesktop || window.__TAURI_INTERNALS__) exposed.push('bridge');
            try { if (parent.document) exposed.push('parent') } catch {}
            try { if (localStorage) exposed.push('storage') } catch {}
            try { document.cookie = 'fixture=1'; if (document.cookie) exposed.push('cookie') } catch {}
            node('scope').textContent = exposed.length ? 'Check failed: ' + exposed.join(', ') : 'Isolated preview';
          </script>`,
      };
      const toolCallId = randomUUID();
      const update = (sessionUpdate, fields) =>
        send({
          method: "session/update",
          params: {
            sessionId,
            update: {
              sessionUpdate,
              toolCallId,
              title: "mcp.ngertiin-tools.render_artifact",
              kind: "other",
              ...fields,
            },
          },
        });
      update("tool_call", {
        status: "in_progress",
        rawInput: { server: "ngertiin-tools", tool: "render_artifact", arguments: artifact },
      });
      const result = await callWorkspaceTool(sessionId, "render_artifact", artifact, (receipt) =>
        update("tool_call_update", { status: "completed", rawOutput: { result: receipt } }),
      ).catch(() => "error");
      if (result !== "ok") update("tool_call_update", { status: "failed" });
      complete(sessionId, result === "ok" ? "published the review." : "could not publish.");
    } else if (action === "scroll") {
      let row = 0;
      const tick = () => {
        if (prompts.get(sessionId) !== prompt) return;
        text(sessionId, `\n\nReview line ${++row} · Project notes and decisions.`);
        if (row < 180) prompt.timer = setTimeout(tick, 140);
        else complete(sessionId, "\n\nReview complete.");
      };
      tick();
    } else if (chat && action !== "resume") {
      const toolCallId = randomUUID();
      const preview = action === "preview" && chat[1] === "direct";
      const update = (sessionUpdate, status, value) =>
        send({
          method: "session/update",
          params: {
            sessionId,
            update: {
              sessionUpdate,
              toolCallId,
              title: "channel_post",
              kind: "other",
              status,
              rawInput: { text: value },
            },
          },
        });
      const post = async () => {
        if (prompts.get(sessionId) !== prompt) return;
        const result = await callWorkspaceTool(sessionId, "channel_post", {
          channelId: chat[2],
          label: "Reply",
          text: chat[1] === "group" ? "Installed fixture completed." : "Installed private reply.",
        }).catch(() => "error");
        if (prompts.get(sessionId) !== prompt) return;
        if (preview)
          update(
            "tool_call_update",
            result === "ok" ? "completed" : "failed",
            "Installed private reply.",
          );
        complete(sessionId, result === "ok" ? "posted." : "could not post.");
      };
      if (preview) {
        update("tool_call", "pending", "Installed");
        prompt.timer = setTimeout(() => {
          if (prompts.get(sessionId) !== prompt) return;
          update("tool_call_update", "pending", "Installed private");
          prompt.timer = setTimeout(post, 1100);
        }, 850);
      } else await post();
    } else if (action === "memory") {
      const sample = [
        ...payload.matchAll(/desktop-test-memory-(personal|team)-([a-f0-9]{12})\b/g),
      ].at(-1);
      if (!sample) {
        complete(sessionId, "missing sample.");
        continue;
      }
      const [, scope, marker] = sample;
      const result = await callWorkspaceTool(sessionId, "save_memory", {
        label: "Save the sample review preference",
        scope,
        type: "fact",
        title: `Review calendar ${marker}`,
        text: `The ${scope} review ${marker} uses the Asia/Makassar time zone.`,
        keywords: ["review", "calendar", marker],
        tags: ["review"],
      }).catch(() => "error");
      complete(sessionId, result === "ok" ? "saved the sample." : "could not save the sample.");
    } else if (action === "routine") {
      complete(sessionId, "scheduled review delivered.");
    } else if (action === "goal") {
      const result = await callWorkspaceTool(sessionId, "capture_goal", {
        label: "Track the review",
        title: "Track the installed review",
        objective: "Track this test review until the release owner responds.",
        expected_revision: 0,
      }).catch(() => "error");
      complete(sessionId, result === "ok" ? "tracked." : "could not track.");
    } else if (action === "question" && !payload.includes("Use the blue folder")) {
      const result = await callWorkspaceTool(sessionId, "request_user_decision", {
        label: "Choose the review folder",
        category: "preference",
        question: "Which folder should hold the review?",
        body: "Choose one folder for this disposable review.",
        options: ["Use the blue folder", "Use the green folder"],
      }).catch(() => "error");
      complete(sessionId, result === "ok" ? "asked." : "could not ask.");
    } else if (action === "pause") {
      text(sessionId, "waiting for stop.");
      prompt.timer = setTimeout(() => complete(sessionId, "Expired."), 55000);
    } else if (action === "permission") {
      waiting.set(prompt.permission, sessionId);
      send({
        id: prompt.permission,
        method: "session/request_permission",
        params: {
          sessionId,
          toolCall: {
            toolCallId: randomUUID(),
            title: "Read the fixture",
            kind: "read",
            status: "pending",
            rawInput: { path: "fixture.txt" },
          },
          options: [
            { kind: "allow_once", optionId: "once", name: "Allow once" },
            { kind: "reject_once", optionId: "reject", name: "Deny" },
          ],
        },
      });
    } else {
      prompt.timer = setTimeout(
        () =>
          complete(
            sessionId,
            action === "resume" && resumed.has(sessionId) ? "resumed." : "completed.",
          ),
        650,
      );
    }
  } else if (method === "session/cancel") {
    if (prompts.has(params.sessionId)) {
      mark("cancelled");
      end(params.sessionId, "cancelled");
    }
    if (id !== undefined) respond(id, {});
  } else if (id !== undefined) {
    send({ id, error: { code: -32601, message: "Unsupported offline request." } });
  }
}
