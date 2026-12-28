// OpenAB owns the outer session. Only the official Muse SDK talks to the
// native host, including resume, approval, model selection and interruption.
import { MuseClient } from '@muse-code/sdk'
import { mkdirSync, realpathSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'
import { museEndpoint } from './proxy.mjs'

const env = process.env
const workspace = realpathSync.native(process.cwd())
const send = (message) =>
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
const approvals = new Map()
let client, endpoint, session, catalog, model, effort, active
let closing = false

class MuseError extends Error {}

function check(condition, message) {
  if (!condition) throw new MuseError(message)
}

function update(value) {
  send({ method: 'session/update', params: { sessionId: session.sessionId, update: value } })
}

function rejectApprovals() {
  for (const decide of approvals.values()) decide()
  approvals.clear()
}

async function close() {
  if (closing) return
  closing = true
  rejectApprovals()
  endpoint?.close()
  await client?.close().catch(() => {})
}

// Use the standard decision relay. Persistent rule changes and session-wide
// approvals are never substituted for a one-time choice.
function approve(request) {
  const once = request.availableChoices.filter((choice) => choice.scope === 'once')
  // A reviewed command may offer only approve-once and abort. In particular,
  // abort is a concrete choiceId. An empty decision closes the MSP session.
  const deny =
    once.find((choice) => choice.decision === 'denied') ??
    once.find((choice) => choice.decision === 'abort')
  const allow = once.find((choice) => choice.decision === 'approved')
  check(deny, 'Muse Code did not offer a one-time refusal.')
  if (!allow || !active || active.stopping || session?.sessionId !== request.sessionId)
    return { choiceId: deny.choiceId }
  const id = 'muse-' + request.approvalId
  const subject = request.subject
  return new Promise((resolve) => {
    approvals.set(id, (outcome) => {
      const selected = outcome?.outcome === 'selected' && outcome.optionId === allow.choiceId
      resolve({ choiceId: selected ? allow.choiceId : deny.choiceId })
    })
    send({
      id,
      method: 'session/request_permission',
      params: {
        sessionId: request.sessionId,
        toolCall: {
          toolCallId: request.itemId,
          title: subject.toolName || subject.kind || 'Muse Code',
          ...(subject.path ? { rawInput: { path: subject.path } } : {}),
        },
        options: [
          { optionId: allow.choiceId, name: allow.label, kind: 'allow_once' },
          { optionId: deny.choiceId, name: deny.label, kind: 'reject_once' },
        ],
      },
    })
  })
}

function mcpServers(servers) {
  const dictionary = (entries) =>
    Object.fromEntries((entries ?? []).map(({ name, value }) => [name, value]))
  return Object.fromEntries(
    servers.map((server) => [
      server.name,
      server.type === 'http'
        ? { transport: 'streamableHttp', url: server.url, headers: dictionary(server.headers) }
        : {
            transport: 'stdio',
            command: server.command,
            args: server.args,
            env: dictionary(server.env),
            framing: 'lineDelimitedJson',
          },
    ]),
  )
}

function controls() {
  const choices = catalog.map((entry) => ({
    value: entry.modelId,
    name: entry.displayLabel || entry.modelId,
  }))
  const selected = catalog.find((entry) => entry.modelId === model)
  const variants = selected?.variants
  return [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      options: choices,
      currentValue: model,
    },
    ...(Array.isArray(variants) && variants.length
      ? [
          {
            id: 'effort',
            name: 'Reasoning effort',
            category: 'thought_level',
            type: 'select',
            options: variants.map((value) => ({ value, name: value })),
            currentValue: effort ?? selected.defaultReasoningEffort ?? variants[0],
          },
        ]
      : []),
  ]
}

async function verifyModel(expected) {
  const { session: current } = await client.request('session/read', {
    sessionId: session.sessionId,
  })
  check(
    current.sessionId === session.sessionId &&
      current.providerId === 'meta' &&
      current.modelId === expected &&
      !current.activeTurnId &&
      realpathSync.native(current.workspaceRoot) === workspace,
    'Muse Code could not verify the selected model, workspace and idle session.',
  )
  model = current.modelId
}

// The SDK passes env as a replacement. A Windows host must be able to
// resolve the system shell without falling back to the signed-in user's
// profile, AppData, credentials or temporary directory.
function windowsSessionEnv(home) {
  if (process.platform !== 'win32') return {}
  const result = {
    USERPROFILE: home,
    APPDATA: join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(home, 'AppData', 'Local'),
    TMP: join(home, 'AppData', 'Local', 'Temp'),
  }
  for (const dir of [result.APPDATA, result.TMP]) mkdirSync(dir, { recursive: true })
  result.TEMP = result.TMP
  // Muse runs PowerShell on Windows. Its SDK replaces the environment.
  // Give the native host the same system command search roots, including
  // Windows PowerShell when the launcher has a minimal PATH. Leave the Git
  // Bash override to providers whose Windows shell actually requires it.
  const root = env.SystemRoot || env.WINDIR
  if (root && isAbsolute(root)) {
    const system = join(root, 'System32')
    const powershell = join(system, 'WindowsPowerShell', 'v1.0')
    result.SHELL = join(powershell, 'powershell.exe')
    result.PATH = [system, powershell, env.PATH].filter(Boolean).join(delimiter)
  }
  for (const key of [
    'SystemRoot',
    'SystemDrive',
    'WINDIR',
    'ComSpec',
    'PATHEXT',
    'ProgramFiles',
    'ProgramFiles(x86)',
    'ProgramW6432',
  ])
    if (env[key]) result[key] = env[key]
  return result
}

async function open(params) {
  check(!client && !session, 'Muse Code already has a session.')
  const home = env.NGERTIIN_SESSION_HOME
  check(
    home && home === env.HOME && env.NGERTIIN_LLM_PROXY_URL && env.OPENAB_CREDENTIALS_DIR,
    'Choose a Muse Code API key for this task.',
  )
  endpoint = await museEndpoint(env)
  const defaults = params._meta?.['ai.ngertiin/runtimeDefaults'] ?? {}
  const allowed = (env.NGERTIIN_LLM_PROXY_MODELS ?? '').split(',').filter(Boolean)
  const chosen = defaults.model === 'default' ? undefined : defaults.model
  check(
    !chosen || !allowed.length || allowed.includes(chosen),
    'This connection does not allow the selected model.',
  )
  const startup = chosen ?? allowed[0]
  client = await MuseClient.spawn({
    museBin: env.NGERTIIN_AGENT_EXECUTABLE || 'muse',
    args: [
      'serve',
      '--provider',
      'meta',
      '--contributor-mode',
      'off',
      '--config',
      'endpoint_transport.base_url=' + JSON.stringify(endpoint.url),
      '--config',
      'endpoint_transport.auth="bearer"',
      // Questions go to the Task's request_user_decision tool and can be
      // answered from Flow, Inbox or Code, even after this process exits.
      '--disable-request-user-input',
      ...(startup ? ['--model', startup] : []),
    ],
    cwd: home,
    env: {
      HOME: home,
      PATH: env.PATH,
      ...windowsSessionEnv(home),
      USER: env.USER,
      LANG: env.LANG || 'en_US.UTF-8',
      META_API_KEY: endpoint.secret,
      MUSE_NO_AUTO_UPDATE: '1',
    },
    clientInfo: { name: 'ngertiin', version: '1.0.0' },
    capabilities: { experimentalApi: true, requestedCapabilities: ['sessionMcp'] },
    shutdownTimeoutMs: 1500,
    onStderr: () => {},
  })
  client.closed.then(() => {
    if (!closing) process.exit(1)
  })
  client.onProtocolError(() => void close().then(() => process.exit(1)))
  check(
    client.initializeResult.sessionDurability === 'durable' &&
      client.initializeResult.grantedCapabilities.includes('sessionMcp'),
    'This Muse Code version does not support durable sessions with tools.',
  )
  check(
    (await client.request('account/read')).state === 'envKey',
    'Muse Code did not accept the selected API-key connection.',
  )
  const { models } = await client.listModels()
  catalog = models.filter(
    (entry) =>
      entry.providerId === 'meta' &&
      !entry.modelId.endsWith('-contributor') &&
      (!allowed.length || allowed.includes(entry.modelId)),
  )
  check(catalog.length, 'Muse Code has no available models for this connection.')
  const config = { mcpServers: mcpServers(params.mcpServers ?? []) }
  if (params.sessionId) {
    session = await client.resumeSession({
      sessionId: params.sessionId,
      config,
      excludeItems: true,
      onApproval: approve,
      ...(chosen && { modelId: chosen }),
    })
    check(session.sessionId === params.sessionId, 'Muse Code returned a different session.')
  } else {
    const modelId =
      startup ??
      catalog.find((entry) => entry.isDefault)?.modelId ??
      catalog.find((entry) => entry.isActive)?.modelId ??
      (catalog.length === 1 ? catalog[0].modelId : null)
    check(
      catalog.some((entry) => entry.modelId === modelId),
      'Choose an available Muse Code model.',
    )
    session = await client.startSession({
      workspaceRoot: workspace,
      providerId: 'meta',
      modelId,
      config,
      approvalMode: 'promptUnmatched',
    })
    session.onApproval(approve)
    model = modelId
  }
  const restored = session.opening?.result.session.modelId
  await verifyModel(chosen ?? model ?? restored)
  check(
    catalog.some((entry) => entry.modelId === model),
    'The previous Muse Code model is unavailable.',
  )
  session.onApprovalError(() => void close().then(() => process.exit(1)))
  session.onGapError(() => void close().then(() => process.exit(1)))
  return { sessionId: session.sessionId, configOptions: controls() }
}

async function change(params) {
  check(!active, 'Wait for this Muse Code turn to finish before changing settings.')
  const option = controls().find((item) => item.id === params.configId)
  check(
    option?.options.some((entry) => entry.value === params.value),
    'Unsupported Muse Code setting.',
  )
  if (params.configId === 'model') {
    await session.setModel({ providerId: 'meta', modelId: params.value })
    await verifyModel(params.value)
    effort = undefined
  } else effort = params.value
  return { configOptions: controls() }
}

const ITEM_METHODS = new Set(['item/started', 'item/updated', 'item/completed'])
const TOOL_KINDS = new Set(['toolCall', 'webSearch', 'userShell'])

function matchesPrefix(text, state) {
  let offset = 0
  for (const chunk of state.chunks) {
    if (!text.startsWith(chunk, offset)) return false
    offset += chunk.length
  }
  return true
}

// Only user-visible messages and safe tool activity cross the adapter boundary.
// MSP deltas follow item/started. An item snapshot may repeat already emitted text.
function observe({ method, params }) {
  if (!active || params.sessionId !== session.sessionId) return
  if (method === 'turn/started') active.turnId ??= params.turnId
  const item = params.item
  if (method === 'item/delta') {
    if (params.field === 'text' && active.messages.has(params.itemId))
      append(params.itemId, params.delta)
    return
  }
  if (!item || item.turnId !== active.turnId || !ITEM_METHODS.has(method)) return
  if (item.kind === 'agentMessage' && item.messagePhase !== 'commentary') {
    let state = active.messages.get(item.itemId)
    if (!state) {
      state = { chunks: [], len: 0 }
      active.messages.set(item.itemId, state)
    }
    if (
      typeof item.text === 'string' &&
      item.text.length > state.len &&
      matchesPrefix(item.text, state)
    )
      append(item.itemId, item.text.slice(state.len))
    if (method === 'item/completed') active.messages.delete(item.itemId)
  } else if (TOOL_KINDS.has(item.kind)) {
    const started = active.tools.has(item.itemId)
    active.tools.add(item.itemId)
    update({
      sessionUpdate: started ? 'tool_call_update' : 'tool_call',
      toolCallId: item.itemId,
      ...(!started && { title: item.tool || item.kind, kind: 'other' }),
      status:
        item.status === 'inProgress'
          ? 'in_progress'
          : item.status === 'completed'
            ? 'completed'
            : 'failed',
    })
  }
}

function append(id, text) {
  if (!text) return
  const state = active.messages.get(id)
  if (state) {
    state.chunks.push(text)
    state.len += text.length
  }
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
}

async function prompt(params) {
  check(!active, 'Muse Code is already processing this turn.')
  check(
    params.prompt.length &&
      params.prompt.every((part) => part.type === 'text' && typeof part.text === 'string'),
    'This Muse Code adapter requires text input.',
  )
  const job = { messages: new Map(), tools: new Set(), stopping: false }
  active = job
  const remove = client.onNotification(observe)
  try {
    job.turn = await session.sendUserTurn({
      input: params.prompt.map(({ text }) => ({ type: 'text', text })),
      ifBusy: 'queue',
      // session/start already established the one verified workspace. A
      // turn-level workspaceRoots is a request to replace that binding.
      // Windows drive paths can differ from MSP's internal canonical form.
      ...(process.platform !== 'win32' && { workspaceRoots: [workspace] }),
      ...(effort && { reasoningEffort: effort }),
    })
    check(!job.turnId || job.turnId === job.turn.turnId, 'The Muse Code turn changed unexpectedly.')
    job.turnId = job.turn.turnId
    if (job.stopping) await job.turn.cancel()
    const outcome = await job.turn.completed
    check(
      outcome.kind === 'completed' && outcome.params.turnId === job.turnId,
      'The outcome of this Muse Code turn is unknown. Check the task before retrying.',
    )
    if (outcome.params.terminal === 'cancelled') return { stopReason: 'cancelled' }
    check(
      outcome.params.terminal === 'completed',
      'Muse Code could not complete the turn. Check the selected connection and model.',
    )
    return { stopReason: 'end_turn' }
  } finally {
    remove()
    active = undefined
    rejectApprovals()
  }
}

async function handle(method, params) {
  if (method === 'initialize')
    return {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } },
      agentInfo: { name: 'muse-msp', version: '1.4.20' },
    }
  if (['session/new', 'session/load', 'session/resume'].includes(method)) return open(params)
  check(session && session.sessionId === params.sessionId, 'Unknown Muse Code session.')
  if (method === 'session/prompt') return prompt(params)
  if (method === 'session/set_config_option') return change(params)
  if (method === 'session/cancel') {
    if (active && !active.stopping) {
      active.stopping = true
      rejectApprovals()
      await active.turn?.cancel()
    }
    return {}
  }
  throw new MuseError('Unsupported Muse Code action.')
}

// A pending prompt must not block cancellation or a user's reply.
createInterface({ input: process.stdin }).on('line', (line) => {
  let frame
  try {
    frame = JSON.parse(line)
  } catch {
    return
  }
  const { method, id, params } = frame
  if (!method) {
    approvals.get(id)?.(frame.result?.outcome)
    approvals.delete(id)
    return
  }
  handle(method, params ?? {}).then(
    (result) => {
      if (id !== undefined) send({ id, result })
    },
    (error) => {
      if (id !== undefined)
        send({
          id,
          error: {
            code: -32603,
            // Keep vendor error bodies and arguments private.
            ...(['invalidParams', 'commandRejected', 'sessionNotLoaded', 'internal',
              'sessionInUse', 'capabilityRequired', 'experimentalRequired'].includes(error?.kind)
              ? { data: { kind: error.kind } }
              : {}),
            message:
              error instanceof MuseError
                ? error.message
                : 'The Muse Code host did not confirm this action.',
          },
        })
      if (['session/new', 'session/load', 'session/resume'].includes(method)) void close()
    },
  )
})
for (const event of ['SIGTERM', 'SIGINT'])
  process.once(event, () => void close().then(() => process.exit(0)))
process.stdin.on('end', () => void close().then(() => process.exit(0)))
