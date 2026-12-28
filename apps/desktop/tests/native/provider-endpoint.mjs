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
      const matched = turn && body.includes(turn.nonce);
      reached.add("model");
      if (matched) {
        reached.add("turn");
        if (provider === "muse-code" && turn.issued && turn.kind === "allow") {
          // Only classify the latest native result. Never log request data,
          // host paths, provider output or environment variables.
          const output = Array.isArray(data.input)
            ? data.input.findLast((item) => item.type === "function_call_output")
            : null;
          if (output) {
            reached.add("tool-result");
            const result = JSON.stringify(output.output);
            for (const [tag, pattern] of [
              ["exit-zero", /exit(?:ed with)?(?:_| )?code.?.?\s*0/i],
              ["permission", /denied|cancelled|declined|rejected|permission/i],
              ["missing", /not found|cannot find|no such|not recognized|os error 2\b/i],
              ["powershell", /powershell|pwsh/i],
              ["bash", /bash|wsl/i],
              ["git-bash", /git bash/i],
              ["bash-unavailable", /git bash is not available for this call/i],
              ["omit-shell", /shell.?.? omitted|leave .?shell.? unset/i],
              ["nothing-ran", /nothing ran/i],
              ["start-failure", /failed to (?:start|spawn|launch)|did not start/i],
              ["only-powershell", /runs powershell only/i],
              ["shell-syntax", /powershell syntax/i],
              ["required-shell", /instead of|must use|must run|only runs/i],
              ["compatibility-check", /looks like/i],
              ["advice", /not bash|use powershell|bash syntax|try again|rewrite|retry/i],
              [
                "shell-selection",
                /selected shell|default shell|shell path|shell executable|resolve.*shell/i,
              ],
              ["shell-start", /launch|start|spawn|createprocess|win32|not installed/i],
              ["startup-file", /profile|policy|script|initializ/i],
              ["approval", /approv|abort|escalat|refus|decision/i],
              ["path", /location|absolute|path|folder|drive|root|mount|outside/i],
              ["sample", /set-content|approval\.txt|synthetic/i],
              ["tool-failed", /tool failed|error|failure/i],
              ["os", /windows|linux|operating system|platform/i],
              ["shell-compat", /hook|compatib|matcher|alias/i],
              ["setup", /initialize|sandbox|administrator|setup|elevation|elevated/i],
              ["command", /command|process|spawn|cannot start/i],
              ["schema", /parameter|argument|unknown field|not a tool|unrecognized/i],
              ["encoding", /encoding|unicode|utf-?8/i],
              ["ok", /success|completed|exited with code 0/i],
              ["timeout", /timed out|timeout/i],
              ["working-directory", /workdir|workspace|directory/i],
              ["unsupported", /not supported|unavailable|unsupported/i],
              ["invalid", /invalid|malformed/i],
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
      if (provider === "muse-code" && ["powershell", "bash", "shell"].includes(action?.[0]))
        reached.add(`tool-${action[0]}`);
      reply({ p, req, res, data, model, provider, action });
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
