// One message model for stored history and live events. What a step read, ran or returned stays out.
import type { AgentPersistedMessage } from '../../../../web/src/api/agent-types'
import type { TurnEvent } from '../../api/turn'

const STATES = ['input-streaming', 'input-available', 'output-available', 'output-error'] as const

type ToolPart = {
  type: 'tool'
  toolCallId: string
  toolName: string
  label?: string
  state: (typeof STATES)[number]
}

export type Part =
  | { type: 'text'; text: string; phase?: 'commentary' | 'final_answer' }
  | { type: 'reasoning'; text: string }
  | ToolPart
  /** `id` without `openab:` is the `waitId` of the conversation's permissions. */
  | {
      type: 'approval'
      id: string
      toolCallId: string
      state: 'approval-requested' | 'approval-responded'
    }
  /** Without a `url`, the file is opened through its `groupId`. */
  | {
      type: 'file'
      fileName?: string
      size?: number
      mediaType?: string
      groupId?: string
      url?: string
    }
  /** `reason` says how a reply was cut off; `errorCode` is what the server refused with. */
  | { type: 'error'; message: string; reason?: string; cause?: string; errorCode?: string }
  /** What someone wrote into the reply while it ran. */
  | { type: 'steering'; id: string; text: string; author?: string }
  /** Something this version of the app cannot show. */
  | { type: 'unknown' }

export type Message = {
  id: string
  role: 'user' | 'assistant'
  author?: string
  /** Milliseconds, or 0 when the server does not say. */
  at: number
  parts: Part[]
  state?: 'queued' | 'failed' | 'streaming'
}

type Fields = Record<string, unknown>

const fields = (value: unknown) => (value && typeof value === 'object' ? value : {}) as Fields
const string = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
const list = <T>(value: unknown) => (Array.isArray(value) ? value : []) as T[]
const authorOf = (metadata: unknown) => string(fields(fields(metadata).sender).displayName)

const textPart = ({ text, phase }: Fields): Part => ({
  type: 'text',
  text: string(text) ?? '',
  phase: phase === 'commentary' || phase === 'final_answer' ? phase : undefined,
})

function toolPart(tool: Fields, name = string(tool.toolName) ?? ''): ToolPart {
  const { label, description, title, question } = fields(tool.input)
  const line = [label, description, title, question].map(string).find(Boolean)

  return {
    type: 'tool',
    toolCallId: string(tool.toolCallId) ?? '',
    // Some runtimes send the whole command as the name.
    toolName: /^[\w.:-]+$/.test(name) ? name : 'tool',
    label: line?.trim().replace(/\s+/g, ' ').slice(0, 96),
    state: STATES.find((state) => state === tool.state) ?? 'input-available',
  }
}

const filePart = (file: Fields, groupId?: string): Part => ({
  type: 'file',
  fileName: string(file.fileName) ?? string(file.filename),
  size: typeof file.size === 'number' ? file.size : undefined,
  mediaType: string(file.mediaType),
  groupId,
  url: string(file.url),
})

function transfer({ groupId, files }: Fields): Part[] {
  const known = list(files).map(fields)

  return (known.length ? known : [{}]).map((file) => filePart(file, string(groupId)))
}

const steeringPart = ({ id, text, metadata }: Fields) => ({
  type: 'steering' as const,
  id: string(id) ?? '',
  text: string(text) ?? '',
  author: authorOf(metadata),
})

const interruptedPart = ({ message, reason, cause }: Fields): Part => ({
  type: 'error',
  message: string(message) ?? '',
  reason: string(reason) ?? 'error',
  cause: string(cause),
})

const STORED: Partial<Record<string, (part: Fields) => Part[]>> = {
  text: (part) => (string(part.text) ? [textPart(part)] : []),
  reasoning: ({ text }) => appendText([], 'reasoning', text),
  tool: (part) => [toolPart(part)],
  file: (part) => [filePart(part)],
  image: (part) => [filePart(part)],
  'local-file': ({ path }) => [filePart({ fileName: string(path)?.split(/[\\/]/).at(-1) })],
  'transfer-upload': transfer,
  'transfer-download': transfer,
  'data-attachment': ({ data }) => transfer(fields(data)),
  'data-steering': ({ data }) => [steeringPart(fields(data))],
  'turn-interrupted': (part) => [interruptedPart(part)],
  'step-start': () => [],
  'memory-ingest': () => [],
  'memory-provenance': () => [],
}

function storedParts(value: unknown): Part[] {
  const part = fields(value)
  const type = string(part.type) ?? ''
  const read = STORED[type]

  if (read) return read(part)

  return type.startsWith('tool-') ? [toolPart(part, type.slice(5))] : [{ type: 'unknown' }]
}

/** A message as `GET /agent/conversations/:id` returns it. */
export function fromStored({
  id,
  role,
  parts,
  metadata,
  createdAt,
}: AgentPersistedMessage): Message {
  return {
    id,
    role,
    author: authorOf(metadata),
    at: Date.parse(metadata?.sentAt ?? createdAt ?? '') || 0,
    parts: parts.flatMap(storedParts),
  }
}

/** Text continues the last block of its kind; a step in between starts a new one. */
function appendText(parts: Part[], type: 'text' | 'reasoning', value: unknown): Part[] {
  const delta = string(value)
  const last = parts.at(-1)

  if (!delta) return parts

  return last?.type === type
    ? [...parts.slice(0, -1), { ...last, text: last.text + delta }]
    : [...parts, { type, text: delta }]
}

/** Puts `part` in the place of the one it updates, or at the end. */
const put = (parts: Part[], part: Part, old?: Part): Part[] =>
  old ? parts.map((other) => (other === old ? part : other)) : [...parts, part]

const isTool = (id: unknown) => (part: Part) => part.type === 'tool' && part.toolCallId === id

function putTool(parts: Part[], event: TurnEvent): Part[] {
  const old = parts.find(isTool(event.toolCallId)) as ToolPart | undefined

  return put(parts, toolPart({ toolName: old?.toolName, ...event }), old)
}

function finishTool(parts: Part[], event: TurnEvent, state: ToolPart['state']): Part[] {
  const id = event.toolCallId

  if (!parts.some(isTool(id))) return parts

  return parts.map((part) => {
    if (part.type === 'tool' && part.toolCallId === id) return { ...part, state }

    return part.type === 'approval' && part.toolCallId === id
      ? { ...part, state: 'approval-responded' }
      : part
  })
}

function putApproval(parts: Part[], event: TurnEvent): Part[] {
  const id = string(event.approvalId) ?? ''
  const toolCallId = string(event.toolCallId) ?? ''

  return parts.some((part) => part.type === 'approval' && part.id === id)
    ? parts
    : [...parts, { type: 'approval', id, toolCallId, state: 'approval-requested' }]
}

function putSteering(parts: Part[], { data }: TurnEvent): Part[] {
  const part = steeringPart(fields(data))
  const same = (other: Part) => other.type === 'steering' && other.id === part.id

  return put(parts, part, parts.find(same))
}

function putError(parts: Part[], { type, errorText, message, errorCode }: TurnEvent): Part[] {
  // The notice of a cut-off reply already says why.
  if (parts.some((part) => part.type === 'error')) return parts
  const code = type === 'error' ? string(errorCode) : type

  return [...parts, { type: 'error', message: string(errorText ?? message) ?? '', errorCode: code }]
}

const LIVE: Partial<Record<string, (parts: Part[], event: TurnEvent) => Part[]>> = {
  'text-start': (parts, event) => [...parts, textPart(event)],
  'text-delta': (parts, { delta }) => appendText(parts, 'text', delta),
  'reasoning-delta': (parts, { delta }) => appendText(parts, 'reasoning', delta),
  'tool-input-start': (parts, event) => putTool(parts, { ...event, state: 'input-streaming' }),
  'tool-input-available': putTool,
  'tool-output-available': (parts, event) => finishTool(parts, event, 'output-available'),
  'tool-output-error': (parts, event) => finishTool(parts, event, 'output-error'),
  'tool-approval-request': putApproval,
  'data-steering': putSteering,
  'turn-interrupted': (parts, event) => [...parts, interruptedPart(event)],
  error: putError,
  'agent-setup-required': putError,
  'conversation-busy': putError,
  'runtime-not-ready': putError,
}

function close(messages: Message[]): Message[] {
  const last = messages.at(-1)

  return last?.state === 'streaming'
    ? [...messages.slice(0, -1), { ...last, state: undefined }]
    : messages
}

function startTurn(messages: Message[], started: Message[]): Message[] {
  if (!started.length) return messages
  const anchor = messages.findIndex(({ id }) => started.some((message) => message.id === id))
  const own = new Map(messages.map((message) => [message.id, message]))

  // What followed the message is sent again after this event.
  return [
    ...close(anchor < 0 ? messages : messages.slice(0, anchor)),
    ...started.map((message) => ({
      ...(own.get(message.id) ?? { ...message, at: message.at || Date.now() }),
      state: undefined,
    })),
  ]
}

/** The stored copy of the turn, from the message that began it. */
function storedTurn(messages: Message[], tail: Message[]): Message[] {
  const from = messages.findIndex(({ id }) => tail.some((message) => message.id === id))

  return from < 0 ? messages : [...messages.slice(0, from), ...tail]
}

/** Adds to the open reply. A message from a person closes it, so the next output opens another. */
function updateReply(messages: Message[], event: TurnEvent, id: string, at: number): Message[] {
  const last = messages.at(-1)
  const taken = messages.some((message) => message.id === id)
  const reply: Message =
    last?.role === 'assistant'
      ? last
      : { id: taken ? `${id}:${String(messages.length)}` : id, role: 'assistant', at, parts: [] }
  const parts = LIVE[event.type]?.(reply.parts, event) ?? reply.parts
  const before = messages.filter((message) => message !== reply)

  return parts === reply.parts ? messages : [...before, { ...reply, parts, state: 'streaming' }]
}

/**
 * The messages after one live event, or the same array when it changes nothing. `streamId` is
 * what the server stores the reply under, so a reload finds the same message.
 */
export function applyEvent(messages: Message[], event: TurnEvent, streamId = 'reply'): Message[] {
  const at = typeof event.emittedAt === 'number' ? event.emittedAt : Date.now()
  const { type } = event

  if (type === 'atlas-turn-start' || type === 'atlas-transcript-tail') {
    const turn = list<AgentPersistedMessage>(event.messages).map(fromStored)

    return type === 'atlas-turn-start' ? startTurn(messages, turn) : storedTurn(messages, turn)
  }
  if (type === 'atlas-autonomous-turn-start') {
    const id = string(event.messageId) ?? streamId
    const kept = messages.filter((message) => message.id !== id)

    return [...close(kept), { id, role: 'assistant', at, parts: [], state: 'streaming' }]
  }
  const next = updateReply(messages, event, streamId, at)
  const failed = next.at(-1)?.parts.at(-1)?.type === 'error'

  return failed || type === 'atlas-turn-complete' || type === 'atlas-turn-paused'
    ? close(next)
    : next
}
