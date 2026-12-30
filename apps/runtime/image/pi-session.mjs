// Pi keeps everything it has in its agent directory: its login (auth.json), its settings,
// its sessions and the MCP servers it connects to (mcp.json). pi-acp passes the session's
// MCP servers nowhere, so they are written to that file, and they hold this conversation's
// credentials. So each session home, that is each conversation and each teammate acting
// in it, gets an agent directory of its own.
//
// It signs in with the root's login (~/.pi/agent/auth.json) and starts on the model the
// sign-in chose, which is copied from the root's settings.
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isChatBinding } from './pi-chat.mjs'

/** The settings a sign-in writes: the model every conversation starts on. */
export const MODEL_SETTINGS = ['defaultProvider', 'defaultModel']

export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

export function writeJson(file, value) {
  const temporary = `${file}.${String(process.pid)}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, file)
}

// An org API key reaches Pi only through the control-plane LLM proxy (C4): the session's
// NGERTIIN_LLM_PROXY_URL ends with the connection's provider, and Pi sends the per-run
// token where it would send the key. Each entry is Pi's provider and its models.json entry.
const PROXIED = {
  'anthropic-api': (url) => ['anthropic', { baseUrl: url }],
  'openai-api': (url) => ['openai', { baseUrl: `${url}/v1` }],
  'custom-openai': (url, models) => [
    'custom-openai',
    { baseUrl: url, api: 'openai-completions', models: models.map((id) => ({ id })) },
  ],
}

/**
 * The models.json and default provider of a session bound to an API-key connection, or
 * undefined. The token is read per request from the file OpenAB rewrites before every
 * prompt, so a later turn's token replaces this one's without restarting Pi.
 */
export function piProxyConfig(sessionEnv = {}, runtimeEnv = process.env) {
  const url = sessionEnv.NGERTIIN_LLM_PROXY_URL
  if (typeof url !== 'string' || !url) return undefined
  const kind = url.slice(url.lastIndexOf('/') + 1)
  if (!PROXIED[kind]) return undefined
  const models = (sessionEnv.NGERTIIN_LLM_PROXY_MODELS ?? '').split(',').filter(Boolean)
  const [provider, entry] = PROXIED[kind](url.replace(/\/+$/u, ''), models)
  const managed = url.endsWith('/llm-proxy/managed/custom-openai')
  if (managed) {
    if (models.length !== 1) throw new Error('Expected a single managed model')
    entry.models = [
      {
        id: models[0],
        input: ['text'],
        contextWindow: 128000,
        maxTokens: 16000,
        reasoning: false,
        compat: {
          supportsStore: false,
          supportsDeveloperRole: false,
          supportsReasoningEffort: false,
          supportsUsageInStreaming: true,
          maxTokensField: 'max_tokens',
          supportsStrictMode: false,
        },
      },
    ]
  }
  const dir = runtimeEnv.OPENAB_CREDENTIALS_DIR
  const tokenPath = dir && join(dir, 'NGERTIIN_LLM_PROXY_TOKEN')
  const shellPath = process.platform === 'win32' ? tokenPath?.replaceAll('\\', '/') : tokenPath
  const apiKey = shellPath
    ? `!cat '${shellPath.replace(/'/gu, `'\\''`)}'`
    : '$NGERTIIN_LLM_PROXY_TOKEN'
  return {
    provider,
    model: models[0],
    ...(managed ? { managed: true } : {}),
    models: { providers: { [provider]: { ...entry, apiKey } } },
  }
}

/** Prepares the agent directory for `sessionHome` and returns it (PI_CODING_AGENT_DIR). */
export function piAgentDir(
  runtimeHome,
  sessionHome,
  workspace = process.cwd(),
  proxy = undefined,
  chatBinding = undefined,
) {
  const root = join(runtimeHome, '.pi', 'agent')
  const dir = join(sessionHome, '.pi', 'agent')
  mkdirSync(root, { recursive: true, mode: 0o700 })
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  // An API-key session gets no login at all: a stored one would beat the proxy (Pi reads
  // auth.json before models.json) and bill the wrong account.
  if (proxy && dir === root) throw new Error('An API-key session needs a session home')
  if (proxy) {
    rmSync(join(dir, 'auth.json'), { force: true })
    writeJson(join(dir, 'models.json'), proxy.models)
  }
  // Otherwise the login and the user's own model providers, as the sign-in last left them:
  // copied, as Windows links files only for administrators.
  else if (dir !== root)
    for (const name of ['auth.json', 'models.json']) {
      rmSync(join(dir, name), { force: true })
      try {
        copyFileSync(join(root, name), join(dir, name))
      } catch {
        // None yet.
      }
    }
  const signedIn = readJson(join(root, 'settings.json'))
  // An API-key session starts on the proxied provider: its first allowed model, or the
  // sign-in's model when that is the same provider.
  const proxyModel =
    proxy?.model ??
    (signedIn.defaultProvider === proxy?.provider ? signedIn.defaultModel : undefined)
  const chosen = proxy
    ? { defaultProvider: proxy.provider, ...(proxyModel ? { defaultModel: proxyModel } : {}) }
    : signedIn
  writeJson(join(dir, 'settings.json'), {
    ...(dir === root ? chosen : {}),
    ...Object.fromEntries(
      MODEL_SETTINGS.filter((key) => typeof chosen[key] === 'string').map((key) => [
        key,
        chosen[key],
      ]),
    ),
    // pi-acp sends the startup listing as the agent's first message otherwise.
    quietStartup: true,
    ...(proxy?.managed ? { retry: { enabled: false } } : {}),
    enableInstallTelemetry: false,
    ...(dir !== root && isChatBinding(chatBinding)
      ? { extensions: [fileURLToPath(new URL('./pi-chat.mjs', import.meta.url))] }
      : {}),
    // A workspace's own extensions and settings never load: no terminal is there to ask.
    defaultProjectTrust: 'never',
    skills: [join(workspace, '.agents', 'skills')],
  })
  return dir
}

// Pi reads `$NAME` in these values as an environment variable and a leading `!` as a command
// to run; a session's values are taken as they are.
export const literal = (value) => {
  const escaped = String(value).replace(/\$/gu, () => '$$')
  return escaped.startsWith('!') ? `$${escaped}` : escaped
}

const pairs = (values) =>
  Object.fromEntries((values ?? []).map(({ name, value }) => [name, literal(value)]))

/** Writes a session's ACP MCP servers as the mcp.json Pi reads when it starts. */
export function writePiMcpServers(agentDir, servers = [], chatBinding = undefined) {
  const mcpServers = Object.fromEntries(
    servers.map((server) => [
      server.name,
      {
        ...(server.url
          ? { url: server.url, headers: pairs(server.headers) }
          : { command: server.command, args: server.args ?? [], env: pairs(server.env) }),
        // Found through Pi's tool_search, as Claude Code defers large MCP tool sets: declaring
        // the product tools (~60, ~115 KB of schema) put ~30k tokens on every model call.
        exposure: 'deferred',
        // Avoid a discovery round trip for chat, handoff and delivery. Pi applies
        // these overrides only to tools offered by the current product session.
        // Private DMs and their work channels expose compact tools instead.
        // All full MCP tools remain available through tool_search.
        ...(server.name === 'ngertiin-tools' && !isChatBinding(chatBinding) && {
          toolExposure: {
            channel_post: 'direct',
            create_thread: 'direct',
            lookup_work: 'direct',
            send_message_to_thread: 'direct',
            report_task: 'direct',
          },
        }),
      },
    ]),
  )
  writeJson(join(agentDir, 'mcp.json'), { mcpServers })
}

// Providers echo part of a rejected key (OpenAI: `sk-proj-****abcd`), and the error is
// shown to everyone in the conversation.
const KEY = /\b(?:(?:sk|pk|rk)[-_]|xai-|gsk_|hf_|nvapi-|AIza)[\w*-]{4,}|\bBearer\s+\S+/gu

export const redactKeys = (text) => text.replace(KEY, '[redacted]')

/**
 * Why a session's last turn failed, as Pi recorded it, or undefined. pi-acp drops the
 * error a provider answered with (a rejected key, a spent quota) and ends the turn as if
 * it had replied, so the answer is read from the session file Pi keeps.
 */
export function piTurnError(agentDir, sessionId) {
  const sessions = join(agentDir, 'sessions')
  try {
    for (const folder of readdirSync(sessions)) {
      const name = readdirSync(join(sessions, folder)).find((file) =>
        file.endsWith(`_${sessionId}.jsonl`),
      )
      if (!name) continue
      // The last message, not the last line: after a prompt over the model's context Pi
      // appends a context_edit that takes the error out of what it sends next time.
      // Read from the end, past a line Pi is still writing.
      const lines = readFileSync(join(sessions, folder, name), 'utf8')
        .trimEnd()
        .split('\n')
      for (const line of lines.reverse()) {
        let entry
        try {
          entry = JSON.parse(line)
        } catch {
          continue
        }
        if (entry?.type !== 'message') continue
        const { message } = entry
        return message?.role === 'assistant' && message.stopReason === 'error'
          ? redactKeys(String(message.errorMessage || 'The model provider returned an error.'))
          : undefined
      }
      return undefined
    }
  } catch {
    return undefined
  }
  return undefined
}
