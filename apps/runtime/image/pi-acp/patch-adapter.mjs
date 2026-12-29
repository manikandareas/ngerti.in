// Pi's ACP adapter queues overlapping prompts. Its RPC process can also take
// a steer in the running agent loop without starting a second prompt.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Forward only into the live Pi turn. Never restore a session to steer it. */
export async function steerPi(session, params, convert) {
  const idle = { outcome: 'promptRequired', reason: 'noRunningTurn' }
  const turn = session?.pendingTurn
  const active = () =>
    session.pendingTurn === turn && session.inAgentLoop && !session.cancelRequested && !turn.closing

  if (!turn || !active() || turn.steering) return idle
  const { message, images } = convert(params.prompt)

  if (!message.trim() && !images.length) throw new Error('Steering requires a non-empty prompt')

  // The RPC accepts a steer even when idle, leaving it for a future prompt.
  // Only hand it a message when the native loop is still taking input.
  const send = async () => {
    const state = await session.proc.request({ type: 'get_state' }, { timeoutMs: 3000 })

    if (
      !active() ||
      !state.success ||
      state.data?.isStreaming !== true ||
      state.data.pendingMessageCount !== 0
    )
      return idle

    turn.steeredMessage = message
    const accepted = await session.proc.request(
      { type: 'steer', message, images },
      { timeoutMs: 5000 },
    )

    if (!accepted.success) return { outcome: 'promptRequired', reason: 'refused' }
    if (accepted.data?.disposition !== 'queued')
      throw new Error('Invalid Pi steering acknowledgement')
    // A late command can cross agent_settled. The settlement guard removes
    // that input before the adapter releases the prompt for a new turn.
    if (turn.closing && turn.queue?.steering?.includes(message)) return idle

    return { outcome: 'injected' }
  }

  turn.steering = send()
  try {
    return await turn.steering
  } finally {
    delete turn.steering
  }
}

export async function settlePiSteering(session) {
  const turn = session.pendingTurn

  if (!turn) return
  turn.closing = true
  await turn.steering?.catch(() => {})
  const queue = turn.queue

  // Pi publishes queue_update both on enqueue and when the message starts.
  // Only discard our own unconsumed input, never another native queue item.
  if (
    turn.steeredMessage !== undefined &&
    queue?.steering?.length === 1 &&
    queue.steering[0] === turn.steeredMessage &&
    queue.followUp?.length === 0
  ) {
    const cleared = await session.proc.request({ type: 'clear_queue' }, { timeoutMs: 3000 })

    if (!cleared.success) throw new Error('Could not clear late Pi steering')
  }
}

// Pi 1.8 RPC sends the tool identity once and strips partial from deltas.
// Give pi-acp the partial input shape it already accepts, only for the
// owner-DM reply. The original toolcall_end is always authoritative.
export function piReplyDelta(turn, event, now = Date.now()) {
  if (!turn || turn.closing || event?.type !== 'message_update') return
  const part = event.assistantMessageEvent

  if (!part || part.partial || (part.toolCall && part.type !== 'toolcall_end')) return
  if (part.type === 'toolcall_start') {
    turn.replyDraft =
      part.toolName === 'channel_post' && typeof part.id === 'string' && part.id
        ? { id: part.id, index: part.contentIndex, json: '', next: 0 }
        : undefined
    return
  }
  const draft = turn.replyDraft

  if (!draft || draft.index !== part.contentIndex) return
  if (part.type === 'toolcall_end') {
    delete turn.replyDraft
    return
  }
  if (part.type !== 'toolcall_delta' || typeof part.delta !== 'string') return
  if (draft.json.length + part.delta.length > 8192) {
    delete turn.replyDraft
    return
  }
  draft.json += part.delta
  if (now < draft.next) return

  // Only complete the first, still open text string. A split JSON escape
  // waits for the next delta. Never publish raw deltas or other arguments.
  const start = /^\s*\{\s*(?:"replyTo"\s*:\s*\d+\s*,\s*)?"text"\s*:\s*(?=")/u.exec(draft.json)

  if (!start) return
  try {
    const text = JSON.parse(draft.json.slice(start[0].length) + '"')

    if (typeof text !== 'string' || !text.trim()) return
    part.toolCall = { id: draft.id, name: 'channel_post', arguments: { text: text.slice(0, 2000) } }
    draft.next = now + 90
    if (text.length >= 2000) delete turn.replyDraft
  } catch {
    // Malformed or no longer in the text field. Wait for the native input.
  }
}

function replaceOnce(source, anchor, replacement) {
  const count = source.split(anchor).length - 1

  if (count !== 1)
    throw new Error(`Expected one pi-acp patch location for ${anchor}, found ${count}.`)

  return source.replace(anchor, () => replacement)
}

export function patchAdapter(source) {
  // Pi is pinned in the image. Suppress the per-session npm version lookup.
  const quiet = replaceOnce(
    source,
    'const updateNotice = buildUpdateNotice();',
    'const updateNotice = null;',
  )
  const initialize =
    '      protocolVersion: requested === supportedVersion ? requested : supportedVersion,'
  const capable = replaceOnce(
    quiet,
    initialize,
    `${initialize}\n      _meta: { steering: { supported: true } },`,
  )
  const handler = '  async prompt(params) {'
  const routed = replaceOnce(
    capable,
    handler,
    `  async extMethod(method, params) {
    if (method !== "_session/steering") throw RequestError3.methodNotFound(method);
    if (typeof params?.sessionId !== "string" || !Array.isArray(params.prompt) || !params.prompt.length)
      throw RequestError3.invalidParams("Steering requires a session and a non-empty prompt");
    return steerPi(this.sessions.maybeGet(params.sessionId), params, promptToPiMessage);
  }
${handler}`,
  )
  const event = '  handlePiEvent(ev) {'
  const observed = replaceOnce(
    routed,
    event,
    `${event}\n    if (process.env.NGERTIIN_BOT_DM) piReplyDelta(this.pendingTurn, ev);\n    if (ev?.type === "queue_update" && this.pendingTurn) this.pendingTurn.queue = ev;`,
  )
  const settle = '  async settleTurn() {'
  const guarded = replaceOnce(
    observed,
    settle,
    `${settle}
    try {
      await settlePiSteering(this);
    } catch (err) {
      this.proc.dispose();
      this.pendingTurn?.reject(err);
      this.pendingTurn = null;
      return;
    }`,
  )

  return `${guarded}\n${steerPi.toString()}\n${settlePiSteering.toString()}\n${piReplyDelta.toString()}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = process.argv[2]

  writeFileSync(target, patchAdapter(readFileSync(target, 'utf8')))
}
