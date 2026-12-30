#!/usr/bin/env node
// The Ngertiin layer for agents that ship their own ACP server (Grok Build, Google
// Antigravity, OpenCode, Hermes Agent, DeepSeek Harness), and for Pi behind the pi-acp
// adapter. Claude Code and Codex get this layer by patching their Node adapters;
// a native binary cannot be patched, so this process sits in front of it instead and
// passes every frame through, except where a Ngertiin session needs something:
//
// - The conversation's environment. OpenAB starts one agent process per session, so
//   the agent is respawned once with the session's env and CLI home before its first
//   session/new, load or resume. The agent's own login stays in the runtime home.
// - The team's skills, the runtime defaults and the MCP credential bridge, exactly as
//   the patched adapters apply them.
// - Ngertiin's instructions, in whatever form the agent accepts them.
import { spawn } from 'node:child_process'
import { lstatSync, mkdirSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { hermesProfile } from './hermes-session.mjs'
import { ngertiinBridgeMcpServers } from './mcp-bridge-config.mjs'
import { openCodeRefusal } from './opencode-session.mjs'
import { piAgentDir, piProxyConfig, piTurnError, writePiMcpServers } from './pi-session.mjs'
import { ngertiinApplyRuntimeDefaults, ngertiinSyncRuntimeSkills } from './runtime-defaults.mjs'
import { ngertiinSessionHomeEnv } from './session-home.mjs'

export const SESSION_META = 'ai.ngertiin/session'

// Same principal-scoped keys the Codex adapter forwards; nothing else in the
// session's env reaches the agent.
const SESSION_ENV = new Set([
  'NGERTIIN_TOKEN',
  'NGERTIIN_BACKEND_URL',
    'NGERTIIN_WEB_URL',
  'NGERTIIN_TEAM_ID',
  'TEAM',
  'NGERTIIN_SESSION_ID',
  'NGERTIIN_SESSION_ACTOR',
  'NGERTIIN_BOT_DM',
  'NGERTIIN_BOT_WORK',
  'NGERTIIN_LLM_PROXY_ENCODING',
  'NGERTIIN_PLAN_API_BASE',
  'NGERTIIN_PLAN_API_TOKEN',
  // The backend clears these for a selected connector, so the runtime's own do
  // not beat it. Codex needs none of them: its shells inherit nothing.
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_PROFILE',
  'GH_TOKEN',
  'GITHUB_TOKEN',
  // The backend selects the provider. Pi and Muse use a per-turn proxy credential.
  'NGERTIIN_LLM_PROXY_URL',
  'NGERTIIN_LLM_PROXY_TOKEN',
  'NGERTIIN_LLM_PROXY_MODELS',
])

export const PROVIDERS = {
  grok: {
    // --no-leader keeps tools in this process, so they run with this session's env
    // rather than in a leader shared by every conversation.
    command: ['grok', 'agent', '--no-leader', 'stdio'],
    home: (runtimeHome) => ({
      GROK_HOME: join(runtimeHome, '.grok'),
      GROK_DISABLE_AUTOUPDATER: '1',
    }),
    // Appended to Grok's own system prompt.
    instruct: (meta, text) => ({ ...meta, rules: text }),
  },
  antigravity: {
    command: (env) => [
      'agy',
      'acp',
      '--process-per-session',
      '--gemini-dir',
      join(env.NGERTIIN_AGENT_HOME, '.gemini'),
    ],
    home: (runtimeHome) => ({ NGERTIIN_AGENT_HOME: runtimeHome }),
    // Reuse the existing first-prompt instruction path.
    instruct: null,
    // Keep separate Ngertiin turns separate: native ACP treats overlapping prompts as steering.
    serialPrompts: true,
  },
  opencode: {
    command: ['opencode', 'acp'],
    home: () => ({ OPENCODE_DISABLE_AUTOUPDATE: '1' }),
    // OpenCode keeps its login (auth.json) and its sessions in XDG_DATA_HOME/opencode,
    // and provider settings such as Bedrock's region in XDG_CONFIG_HOME/opencode. Only
    // those directories are shared with the runtime home; the rest of the XDG
    // directories stays the conversation's own, as for every other tool.
    shared: [join('.local', 'share', 'opencode'), join('.config', 'opencode')],
    // No system prompt parameter over ACP: the instructions lead the first prompt.
    instruct: null,
    // A prompt sent while a turn runs joins that turn instead of starting its own.
    serialPrompts: true,
    // A refused turn never ends on its own: see opencode-session.mjs.
    refusal: (env, sessionId, since) =>
      openCodeRefusal(
        env.XDG_DATA_HOME || join(env.HOME || homedir(), '.local', 'share'),
        sessionId,
        since,
      ),
  },
  hermes: {
    command: ['hermes', 'acp'],
    // A profile, and so a background daemon, of the session home's own: see hermes-session.mjs.
    home: (runtimeHome, sessionHome) => ({
      HERMES_HOME: hermesProfile(runtimeHome, sessionHome ?? runtimeHome),
    }),
    // Hermes reads no _meta: the instructions lead the first prompt.
    instruct: null,
    serialPrompts: true,
  },
  dsh: {
    command: ['dsh', '--profile', 'acp'],
    // Its login (.credentials.yaml), profiles and sessions, in the runtime home.
    home: (runtimeHome) => ({ DSH_HOME: join(runtimeHome, '.dsh') }),
    instruct: null,
    serialPrompts: true,
    // DSH resumes a session without replaying it, and has no session/load; OpenAB only
    // loads, so a load is sent as a resume.
    loadAsResume: true,
  },
  pi: {
    // Pi speaks its own RPC, not ACP: pi-acp, installed beside this file, runs the CLI.
    adapter: true,
    command: [
      process.execPath,
      fileURLToPath(new URL('./node_modules/pi-acp/dist/index.js', import.meta.url)),
    ],
    // An agent directory of the session home's own: see pi-session.mjs.
    home: (runtimeHome, sessionHome, runtimeEnv, sessionEnv) => ({
      PI_CODING_AGENT_DIR: piAgentDir(
        runtimeHome,
        sessionHome ?? runtimeHome,
        undefined,
        piProxyConfig(sessionEnv, runtimeEnv),
        sessionEnv.NGERTIIN_BOT_DM ?? sessionEnv.NGERTIIN_BOT_WORK,
      ),
      PI_ACP_PI_COMMAND: runtimeEnv.NGERTIIN_AGENT_EXECUTABLE || 'pi',
    }),
    // pi-acp passes a session's MCP servers nowhere; Pi reads them from its agent directory.
    mcpServers: (env, servers) =>
      writePiMcpServers(
        env.PI_CODING_AGENT_DIR,
        servers,
        env.NGERTIIN_BOT_DM ?? env.NGERTIIN_BOT_WORK,
      ),
    // pi-acp ends a failed turn as if Pi had replied; Pi's session file says why it failed.
    turnError: (env, sessionId) => piTurnError(env.PI_CODING_AGENT_DIR, sessionId),
    instruct: null,
    serialPrompts: true,
  },
  'muse-code': {
    adapter: true,
    command: [process.execPath, fileURLToPath(new URL('./muse-msp/adapter.mjs', import.meta.url))],
    home: () => ({}),
    instruct: null,
    serialPrompts: true,
  },
}

export function sessionContext(params) {
  const context = params?._meta?.[SESSION_META]
  return context && typeof context === 'object' ? context : undefined
}

export function agentEnv(provider, context, runtimeEnv = process.env) {
  const runtimeHome = runtimeEnv.HOME || homedir()
  const env = Object.fromEntries(
    Object.entries(context?.env ?? {}).filter(
      ([key, value]) => SESSION_ENV.has(key) && typeof value === 'string',
    ),
  )
  const sessionHome = ngertiinSessionHomeEnv(env, runtimeEnv)
  if (sessionHome.NGERTIIN_SESSION_HOME)
    for (const path of PROVIDERS[provider].shared ?? [])
      shareFromRuntimeHome(path, sessionHome.NGERTIIN_SESSION_HOME, runtimeHome)
  // The provider's home is pinned to the runtime's home after the session home moves HOME.
  const providerHomeEnv = PROVIDERS[provider].home(
    runtimeHome,
    sessionHome.NGERTIIN_SESSION_HOME,
    runtimeEnv,
    env,
  )

  return {
    ...runtimeEnv,
    ...env,
    ...sessionHome,
    ...providerHomeEnv,
  }
}

/** Links `path` in the conversation's home to the same path in the runtime's home. */
function shareFromRuntimeHome(path, sessionHome, runtimeHome) {
  const link = join(sessionHome, path)
  mkdirSync(join(runtimeHome, path), { recursive: true, mode: 0o700 })
  mkdirSync(dirname(link), { recursive: true, mode: 0o700 })
  try {
    lstatSync(link)
    return
  } catch {}
  try {
    // A junction on Windows, where a symlink needs Developer Mode or an administrator.
    symlinkSync(join(runtimeHome, path), link, 'junction')
  } catch (error) {
    // Unshared, the agent starts without the runtime's login there; the turn still runs.
    process.stderr.write(
      `ngertiin: could not share ${path} with the runtime home: ${error.message}\n`,
    )
  }
}

// The lifecycle the backend reads for every agent, as the Claude adapter is patched
// to report it: active while a turn runs, idle once it ends. A turn the agent starts
// on its own (a Grok scheduler wakeup) opens and closes with it too.
const TURN_OPENERS = new Set([
  'user_message_chunk',
  'agent_thought_chunk',
  'agent_message_chunk',
  'tool_call',
])

export function sessionState(sessionId, state) {
  return {
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId,
      update: {
        sessionUpdate: 'session_info_update',
        _meta: { 'ai.ngertiin/sessionState': { state } },
      },
    },
  }
}

function toolUpdate(sessionId, toolCallId, status, meta) {
  return {
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId,
      update: { sessionUpdate: 'tool_call_update', toolCallId, status, _meta: meta },
    },
  }
}

export function instructionsBlock(text) {
  return { type: 'text', text: `<ngertiin-instructions>\n${text}\n</ngertiin-instructions>` }
}

export function runShim({
  provider,
  input = process.stdin,
  output = process.stdout,
  runtimeEnv = process.env,
  spawnAgent = (command, env) =>
    spawn(command[0], command.slice(1), {
      env,
      stdio: ['pipe', 'pipe', 'inherit'],
      windowsHide: true,
    }),
  onExit = (code) => process.exit(code),
  // How long a prompt's answer gets to close its turn upstream before the
  // turn the agent started next is released.
  settleMs = 1000,
  // How often an open turn checks whether its provider refused it (spec.refusal), once
  // the agent has sent nothing for the session for `refusalQuietMs`.
  refusalPollMs = 1500,
  refusalQuietMs = 15_000,
}) {
  const spec = PROVIDERS[provider]
  if (!spec) throw new Error(`Unknown ACP provider: ${String(provider)}`)
  const write = (message) => output.write(`${JSON.stringify(message)}\n`)
  const pendingInstructions = new Map()
  // session/prompt ids in flight, by session, and the sessions running a turn the
  // agent started on its own.
  const prompts = new Map()
  const promptCounts = new Map()
  const refusalTimers = new Map()
  const releaseTimers = new Set()
  const autonomous = new Set()
  // Sessions being loaded or resumed: the history the agent replays is not a turn.
  const opening = new Set()
  // A prompt's turn can end before its answer reaches the client, and a wakeup can
  // start in between; until the answer, the session's later updates wait here.
  const held = new Map()
  const queued = new Map()
  // Grok's background commands, by task: shown as the running terminal of the
  // tool that started them until the task itself reports how it ended.
  const tasks = new Map()
  const internal = new Map()
  const transforms = new Map()
  // Why each prompt's provider refused it; the agent's answer to the cancel closes them.
  const refused = new Map()
  // When the agent last sent anything for each session.
  const heard = new Map()
  let initialize
  let agent
  let reader
  let agentEnvironment
  // The session home the agent was last started in; null until a session binds it.
  let boundHome = null
  let nextId = 0
  // Antigravity asks the client with string ids ("jetski-acp-front:2"), which OpenAB's
  // numeric JSON-RPC ids cannot carry: its permission request was dropped and the tool
  // call waited forever. Such a request goes on under a numeric alias, far above the
  // agent's own ids, and the client's answer returns under the agent's id.
  const foreignIds = new Map()
  let nextForeignId = 2 ** 40

  const start = (env) => {
    if (agent) {
      const previous = agent
      agent = undefined
      boundHome = null
      reader.close()
      previous.stdin.end()
      previous.kill('SIGTERM')
      for (const timer of refusalTimers.values()) clearInterval(timer)
      for (const timer of releaseTimers) clearTimeout(timer)
      // Detach old callbacks without sending failures or replies to a different session.
      for (const state of [
        refusalTimers, releaseTimers, heard, internal, transforms, foreignIds, tasks, held,
        prompts, promptCounts, autonomous, opening, queued, refused, pendingInstructions,
      ]) state.clear()
    }
    // A computer running the agent locally names its own CLI, which may be off PATH.
    const [command, ...args] = typeof spec.command === 'function' ? spec.command(env) : spec.command
    // An adapter runs the CLI itself, named to it in its home's environment.
    const executable = spec.adapter ? command : env.NGERTIIN_AGENT_EXECUTABLE || command
    const child = spawnAgent([executable, ...args], env)
    agent = child
    agentEnvironment = env
    // The agent is the session: when it ends, so does this process.
    child.on('exit', (code) => {
      if (agent === child) onExit(code ?? 1)
    })
    reader = createInterface({ input: child.stdout })
    reader.on('line', (line) => {
      if (agent !== child) return
      let message
      try {
        message = JSON.parse(line)
      } catch {
        return output.write(`${line}\n`)
      }
      fromAgent(message, line)
    })
  }
  const forward = (message, rawLine) => {
    const isResponse = message.id !== undefined && message.method === undefined
    if (isResponse && internal.has(message.id)) {
      const settle = internal.get(message.id)
      internal.delete(message.id)
      return settle(message)
    }
    if (isResponse && transforms.has(message.id)) {
      const transform = transforms.get(message.id)
      transforms.delete(message.id)
      const child = agent
      const deliver = (reply) => {
        if (agent === child) write(reply)
      }
      return void transform(message).then(deliver, (error) =>
        deliver({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32603, message: error.message },
        }),
      )
    }
    if (rawLine !== undefined) output.write(`${rawLine}\n`)
    else write(message)
  }
  const prompting = (sessionId) => promptCounts.has(sessionId)
  const backgrounded = (id) => {
    for (const tool of tasks.values()) if (tool === id) return true
    return false
  }
  const fromAgent = (message, rawLine) => {
    // Drop the original bytes at every transformation, including id translation.
    if (message.method && typeof message.id === 'string') {
      const alias = nextForeignId++
      foreignIds.set(alias, message.id)
      message = { ...message, id: alias }
      rawLine = undefined
    }
    const sessionId = message.params?.sessionId
    if (heard.has(sessionId)) heard.set(sessionId, Date.now())
    const kind = message.params?.update?.sessionUpdate
    if (message.method && held.has(sessionId)) return void held.get(sessionId).push(message)
    if (message.method === undefined && prompts.has(message.id)) {
      const promptSession = prompts.get(message.id)
      prompts.delete(message.id)
      clearInterval(refusalTimers.get(message.id))
      refusalTimers.delete(message.id)
      const remaining = promptCounts.get(promptSession) - 1
      if (remaining) promptCounts.set(promptSession, remaining)
      else {
        promptCounts.delete(promptSession)
        heard.delete(promptSession)
      }
      // Cancelled by this process for its provider's refusal, or a refusal the agent ended as
      // if it had replied.
      const failure =
        refused.get(message.id) ??
        (message.result && spec.turnError?.(agentEnvironment, promptSession))
      refused.delete(message.id)
      // A failed turn answers as Claude Code's does, so every client shows why it failed.
      forward(
        failure
          ? {
              jsonrpc: '2.0',
              id: message.id,
              error: {
                code: -32603,
                message: `Internal error: The model provider refused the request: ${failure}`,
              },
            }
          : message,
        failure ? undefined : rawLine,
      )
      const next = queued.get(promptSession)?.shift()
      if (next) sendPrompt(next)
      else queued.delete(promptSession)
      if (!prompting(promptSession)) write(sessionState(promptSession, 'idle'))
      const later = held.get(promptSession)
      if (later) {
        const timer = setTimeout(() => {
          releaseTimers.delete(timer)
          held.delete(promptSession)
          for (const update of later) fromAgent(update)
        }, settleMs)
        releaseTimers.add(timer)
      }
      return
    }
    if (kind === 'task_backgrounded') {
      const update = message.params.update
      tasks.set(update.task_id, update.tool_call_id)
      return write(
        toolUpdate(sessionId, update.tool_call_id, 'in_progress', {
          terminal_info: { terminalId: update.task_id, command: update.command },
        }),
      )
    }
    if (kind === 'task_completed') {
      const task = message.params.update.task_snapshot ?? {}
      const toolCallId = tasks.get(task.task_id)
      if (!toolCallId) return forward(message, rawLine)
      tasks.delete(task.task_id)
      return write(
        toolUpdate(sessionId, toolCallId, task.exit_code === 0 ? 'completed' : 'failed', {
          terminal_info: { terminalId: task.task_id },
          ...(typeof task.output === 'string' ? { terminal_output: task.output } : {}),
          terminal_exit: { exitCode: task.exit_code ?? null, signal: task.signal ?? null },
        }),
      )
    }
    // The tool only started the command; it runs until the task completes.
    const toolCallId = message.params?.update?.toolCallId
    if (
      kind === 'tool_call_update' &&
      message.params.update.status === 'completed' &&
      backgrounded(toolCallId)
    ) {
      rawLine = undefined
      message = {
        ...message,
        params: { ...message.params, update: { ...message.params.update, status: 'in_progress' } },
      }
    }
    if (kind === 'turn_completed' && autonomous.delete(sessionId)) {
      forward(message, rawLine)
      return write(sessionState(sessionId, 'idle'))
    }
    if (kind === 'turn_completed' && prompting(sessionId)) held.set(sessionId, [])
    // Output no prompt asked for opens a turn the agent started on its own: a
    // wakeup's reminder, its first thought or text, or a new tool. A tool update
    // alone is a background command reporting, not a turn.
    if (
      TURN_OPENERS.has(kind) &&
      !opening.has(sessionId) &&
      !prompting(sessionId) &&
      !autonomous.has(sessionId)
    ) {
      autonomous.add(sessionId)
      write(sessionState(sessionId, 'active'))
    }
    forward(message, rawLine)
  }
  const send = (message) => agent.stdin.write(`${JSON.stringify(message)}\n`)
  const watchRefusal = (id, sessionId) => {
    // The clock the agent's log shares; a second's slack for the prompt reaching it first.
    const since = Date.now() - 1000
    heard.set(sessionId, Date.now())
    const timer = setInterval(() => {
      if (prompts.get(id) !== sessionId) return clearInterval(timer)
      // A turn the agent is still answering is not refused.
      if (Date.now() - heard.get(sessionId) < refusalQuietMs) return
      let why
      try {
        why = spec.refusal(agentEnvironment, sessionId, since)
      } catch {
        // Whatever cannot be read leaves the turn as it is.
      }
      if (!why) return
      clearInterval(timer)
      refused.set(id, why)
      send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } })
    }, refusalPollMs)
    refusalTimers.set(id, timer)
    timer.unref?.()
  }
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = `ngertiin-shim-${String(++nextId)}`
      internal.set(id, (message) =>
        message.error ? reject(new Error(message.error.message)) : resolve(message.result),
      )
      send({ jsonrpc: '2.0', id, method, params })
    })

  const openSession = async (message) => {
    const context = sessionContext(message.params)
    const env = context?.env ? agentEnv(provider, context, runtimeEnv) : undefined
    // A conversation that gains or drops an API key restarts too: the agent's login changes.
    const binding = env
      ? JSON.stringify([
          env.NGERTIIN_SESSION_HOME,
          env.NGERTIIN_LLM_PROXY_URL,
          env.NGERTIIN_BOT_DM,
          env.NGERTIIN_BOT_WORK,
          env.NGERTIIN_LLM_PROXY_ENCODING,
        ])
      : ''
    if (env && binding !== boundHome) {
      // The agent runs under the runtime's own env, or the previous actor's when
      // a teammate now acts in the conversation; restart it under this one's
      // before it opens the session. The client already holds the initialize answer.
      start(env)
      boundHome = binding
      if (initialize) await request('initialize', initialize.params)
    }
    await ngertiinSyncRuntimeSkills(message.params)
    let meta = message.params?._meta ?? {}
    const text = typeof context?.systemPrompt === 'string' ? context.systemPrompt : ''
    if (text && spec.instruct) meta = spec.instruct(meta, text)
    const params = {
      ...message.params,
      _meta: meta,
      mcpServers: ngertiinBridgeMcpServers(message.params?.mcpServers ?? [], runtimeEnv),
    }
    spec.mcpServers?.(agentEnvironment, params.mcpServers)
    if (params.sessionId) opening.add(params.sessionId)
    transforms.set(message.id, async (reply) => {
      opening.delete(params.sessionId)
      if (reply.error) return reply
      // A loaded or resumed session gets the current instructions too.
      const sessionId = reply.result?.sessionId ?? params.sessionId
      if (text && !spec.instruct) pendingInstructions.set(sessionId, text)
      const child = agent
      const agentApi = {
        setSessionConfigOption: (options) => {
          if (agent !== child) throw new Error('Agent session ended')
          return request('session/set_config_option', options)
        },
      }
      return {
        ...reply,
        result: await ngertiinApplyRuntimeDefaults(
          agentApi,
          { ...params, sessionId },
          reply.result,
          message.method !== 'session/new',
        ),
      }
    })
    send({ ...message, params })
  }

  const handle = async (message) => {
    if (message.method === undefined && foreignIds.has(message.id)) {
      const id = foreignIds.get(message.id)
      foreignIds.delete(message.id)
      return send({ ...message, id })
    }
    if (message.method === 'initialize') {
      // OpenAB offers to run terminals itself, in the gateway's environment rather
      // than this session's. The agent runs its own commands, as Claude and Codex do.
      const params = message.params ?? {}
      message = {
        ...message,
        params: {
          ...params,
          clientCapabilities: { ...params.clientCapabilities, terminal: false },
        },
      }
      initialize = message
      if (spec.loadAsResume)
        transforms.set(message.id, async (reply) => {
          const capabilities = reply.result?.agentCapabilities
          if (!capabilities) return reply
          return {
            ...reply,
            result: {
              ...reply.result,
              agentCapabilities: { ...capabilities, loadSession: true },
            },
          }
        })
    }
    if (spec.loadAsResume && message.method === 'session/load')
      message = { ...message, method: 'session/resume' }
    if (['session/new', 'session/load', 'session/resume'].includes(message.method))
      return openSession(message)
    const sessionId = message.params?.sessionId
    if (message.method === 'session/cancel') {
      // A stop also ends the prompts waiting behind the one it cancels.
      for (const waiting of queued.get(sessionId) ?? [])
        write({ jsonrpc: '2.0', id: waiting.id, result: { stopReason: 'cancelled' } })
      queued.delete(sessionId)
    }
    if (message.method !== 'session/prompt') return send(message)
    if (spec.serialPrompts && prompting(sessionId)) {
      if (!queued.has(sessionId)) queued.set(sessionId, [])
      return void queued.get(sessionId).push(message)
    }
    sendPrompt(message)
  }
  const sendPrompt = (message) => {
    const sessionId = message.params.sessionId
    prompts.set(message.id, sessionId)
    promptCounts.set(sessionId, (promptCounts.get(sessionId) ?? 0) + 1)
    if (spec.refusal) watchRefusal(message.id, sessionId)
    write(sessionState(sessionId, 'active'))
    const text = pendingInstructions.get(sessionId)
    pendingInstructions.delete(sessionId)
    send(
      text
        ? {
            ...message,
            params: {
              ...message.params,
              prompt: [instructionsBlock(text), ...message.params.prompt],
            },
          }
        : message,
    )
  }

  start(agentEnv(provider, undefined, runtimeEnv))
  // Frames are handled in order: a prompt must not overtake the session it belongs to.
  let queue = Promise.resolve()
  createInterface({ input }).on('line', (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    queue = queue.then(() =>
      handle(message).catch((error) => {
        if (message.id !== undefined)
          write({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: error.message } })
      }),
    )
  })
  input.on('end', () => agent?.stdin.end())
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runShim({ provider: process.argv[2] })
}
