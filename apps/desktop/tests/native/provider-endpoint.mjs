import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  codexProviderConfig,
  PROVIDER_KEY_ENV,
} from "../../../web/host/main/local-runtime/custom-provider.ts";
import { installPiQuestion, requestedAction } from "./provider-approval.mjs";
import { reply } from "./provider-frames.mjs";

const piProxy = "/internal/llm-proxy/managed/custom-openai";
const museProxy = "/internal/llm-proxy/muse-code";
const routes = {
  "claude-code": ["claude-sonnet-4-6", "/v1/messages"],
  codex: ["gpt-5.4", "/v1/responses"],
  opencode: ["fixture-model", "/v1/chat/completions"],
  pi: ["fixture-model", `${piProxy}/chat/completions`],
  "muse-code": ["muse-spark", `${museProxy}/v1/responses`],
};

function save(dir, path, value) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, path), JSON.stringify(value), { mode: 0o600 });
}

// A disposable model endpoint. All requests must present the current test
// credential, including those forwarded through the Muse and Pi proxies.
export async function endpoint(launch, env, context) {
  const { provider, workspace, agentHome } = launch;
  const [model, route] = routes[provider];
  let key = `sk-${randomUUID()}`,
    turn;
  const attachment = join(workspace, "Sample 雪.txt");
  writeFileSync(attachment, "Synthetic text", { flag: "wx" });
  const uri = pathToFileURL(attachment).href;
  const reached = new Set();
  const server = createServer(async (req, res) => {
    reached.add("request");
    try {
      const p = req.url.split("?")[0];
      const catalog =
        provider === "muse-code" && req.method === "GET" && p === `${museProxy}/muse-code/models`;
      if (!catalog && (req.method !== "POST" || p !== route)) return res.writeHead(404).end();
      const selected =
        req.headers.authorization === `Bearer ${key}` || req.headers["x-api-key"] === key;
      if (!selected) return res.writeHead(401).end();
      reached.add(catalog ? "catalog" : "authenticated");
      if (catalog) return reply({ p, req, res, model });
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4_000_000) return res.writeHead(413).end();
      }
      const data = JSON.parse(body);
      if (data.model !== model) return res.writeHead(400).end();
      // Claude can issue a second, tool-free background request with the
      // same user text. It can arrive before the interactive stream. Its
      // disconnect is not proof that the active turn was cancelled.
      const primary = provider !== "claude-code" || (data.stream && data.tools?.length > 0);
      const matched = primary && turn && body.includes(turn.nonce);
      reached.add("model");
      if (matched) {
        reached.add("turn");
        if (provider === "muse-code" && turn.issued && turn.kind === "allow") {
          // Earlier refusals can appear in a later request's history.
          // Only classify the action sent for this exact decision.
          const output =
            Array.isArray(data.input) && turn.approvalCall
              ? data.input.findLast(
                  (item) =>
                    item.type === "function_call_output" && item.call_id === turn.approvalCall,
                )
              : null;
          if (output) {
            reached.add("tool-result");
            const result = JSON.stringify(output.output);
            // Fixed diagnostic categories only. No command, arguments,
            // environment values, paths or tool output may enter CI logs.
            for (const [tag, pattern] of [
              ["tool-failed", /tool failed|error|failure/i],
              ["permission", /denied|cancelled|declined|rejected|permission/i],
              ["missing", /not found|cannot find|no such|not recognized|os error 2\b/i],
              ["powershell", /powershell/i],
              ["pwsh", /pwsh/i],
              ["bash", /bash/i],
              ["wsl", /wsl/i],
              ["git-bash", /git bash/i],
              ["shell-route", /muse\.(bash|powershell)|shell tool/i],
              ["wrong-shell", /powershell.{0,64}instead of.{0,24}bash/i],
              ["alternate-shell", /bash.{0,64}instead of.{0,24}powershell/i],
              ["select-shell", /instead of/i],
              ["required-shell", /must use|must run|only runs/i],
              ["spawn", /spawn|createprocess/i],
              ["win32", /win32|not installed/i],
              ["launch", /launch/i],
              ["start", /start/i],
              ["terminal", /tty|terminal|pty|console/i],
              ["session", /session/i],
              ["shell-config", /config|shell path|shell executable|default shell/i],
              ["policy", /policy|sandbox|administrator|elevation/i],
              ["environment", /environment|env:|path|cwd|directory|workspace/i],
              ["arguments", /parameter|argument|schema|syntax|unexpected/i],
              ["unsupported", /not supported|unavailable|unsupported/i],
              ["timeout", /timed out|timeout/i],
              ["exit", /exited|exit.code/i],
              ["success", /success|completed|exited with code 0/i],
            ])
              if (pattern.test(result)) reached.add(tag);
          }
        }
        turn.attached ||= body.includes(uri);
        if (turn.kind === "pending") {
          const active = turn;
          active.pending = true;
          res.once("close", () => {
            active.closed = true;
          });
          return;
        }
      }
      const action = requestedAction(launch, matched ? turn : undefined, data);
      const callId = reply({ p, req, res, data, model, provider, action });
      if (provider === "muse-code" && ["powershell", "bash", "shell"].includes(action?.[0])) {
        reached.add(`tool-${action[0]}`);
        turn.approvalCall = callId;
      }
      reached.add("response");
    } catch {
      res.destroy();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}`;
  const credential = join(env.OPENAB_CREDENTIALS_DIR, "NGERTIIN_LLM_PROXY_TOKEN");
  try {
    if (provider === "pi") installPiQuestion(launch, context);
    if (provider === "pi" || provider === "muse-code") {
      context.NGERTIIN_LLM_PROXY_URL = url + (provider === "pi" ? piProxy : museProxy);
      context.NGERTIIN_LLM_PROXY_MODELS = model;
      writeFileSync(credential, key, { mode: 0o600 });
    } else if (provider === "codex") {
      env[PROVIDER_KEY_ENV.codex] = key;
      writeFileSync(
        join(agentHome, "config.toml"),
        codexProviderConfig("", { baseUrl: `${url}/v1`, models: [model] }),
      );
    } else if (provider === "claude-code") {
      env[PROVIDER_KEY_ENV[provider]] = key;
      env.ANTHROPIC_BASE_URL = url;
      env.ANTHROPIC_MODEL = model;
      save(agentHome, "settings.json", {
        env: { ANTHROPIC_BASE_URL: url },
        availableModels: [model],
        model,
      });
    } else if (provider === "opencode") {
      save(join(agentHome, ".local/share/opencode"), "auth.json", {
        fixture: { type: "api", key },
      });
      save(join(agentHome, ".config/opencode"), "opencode.json", {
        permission: "ask",
        enabled_providers: ["fixture"],
        model: `fixture/${model}`,
        provider: {
          fixture: {
            npm: "@ai-sdk/openai-compatible",
            name: "Local provider",
            options: { baseURL: `${url}/v1` },
            models: { [model]: { name: "Local model", limit: { context: 64000, output: 4096 } } },
          },
        },
      });
    } else throw Error();
  } catch {
    server.close();
    throw Error();
  }
  return {
    stages: () => [...reached].join(",") || "none",
    get asking() {
      return turn?.issued === true;
    },
    get pending() {
      return turn.pending;
    },
    get closed() {
      return turn.closed;
    },
    prepare(kind) {
      reached.clear();
      const nonce = randomUUID();
      turn = { kind, nonce, attached: false, pending: false, closed: false };
      // OpenAB sends a text attachment as a Markdown file reference.
      return `${nonce} [Sample 雪.txt](${uri})`;
    },
    verify() {
      if (!turn.attached) throw Error();
    },
    rotate() {
      key = randomUUID();
      writeFileSync(credential, key);
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
