// One message model for stored history and live events. What a step read, ran or returned stays out.
import type { AgentPersistedMessage } from '../../../../web/src/api/agent-types'
import type { FaceOf } from '../../kit/face'

const STATES = ['input-streaming', 'input-available', 'output-available', 'output-error'] as const

export type ToolPart = {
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
  /** A line from the chat itself. The one part of its message, which nobody wrote. */
  | {
      type: 'notice'
      code: string
      target?: string
      fromFace?: FaceOf
      toFace?: FaceOf
      name?: string
      sessionId?: string
      count?: number
      at: number
    }
  /** Something this version of the app cannot show. */
  | { type: 'unknown' }

export type Message = {
  id: string
  role: 'user' | 'assistant'
  /** Missing on a reply, and on a message from before the server kept its sender. */
  from?: 'user' | 'agent' | 'system'
  /** A Bot's `id` is its conversation. */
  sender?: { id: string; name: string }
  /** The message it answers. */
  reply?: { id?: string; author: string; text: string }
  /** The question it answers. */
  requestId?: string
  /** Milliseconds, or 0 when the server does not say. */
  at: number
  parts: Part[]
  state?: 'queued' | 'failed' | 'streaming'
}

export type Fields = Record<string, unknown>

export const fields = (value: unknown) =>
  (value && typeof value === 'object' ? value : {}) as Fields
export const string = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
export const list = <T>(value: unknown) => (Array.isArray(value) ? value : []) as T[]
const nameOf = (metadata: unknown) => string(fields(fields(metadata).sender).displayName)

export const textPart = ({ text, phase }: Fields): Part => ({
  type: 'text',
  text: string(text) ?? '',
  phase: phase === 'commentary' || phase === 'final_answer' ? phase : undefined,
})

// A path or an address, anywhere in the line.
const PLACE = /(?:^|[\s"'`(=])(?:~|\.{1,2})?\/\S|\b[a-z]:\\|:\/\/|\w\/[\w./-]*\.\w/i

export function toolPart(tool: Fields, name = string(tool.toolName) ?? ''): ToolPart {
  const { label, description, title, question } = fields(tool.input)
  const asked = name.endsWith('request_user_decision') ? question : undefined
  const line = [label, description, title, asked].map(string).find(Boolean)

  return {
    type: 'tool',
    toolCallId: string(tool.toolCallId) ?? '',
    // Some runtimes send the whole command as the name.
    toolName: /^[\w.:-]+$/.test(name) ? name : 'tool',
    label: line && PLACE.test(line) ? undefined : line?.trim().replace(/\s+/g, ' ').slice(0, 96),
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

export const steeringPart = ({ id, text, metadata }: Fields) => ({
  type: 'steering' as const,
  id: string(id) ?? '',
  text: string(text) ?? '',
  author: nameOf(metadata),
})

export const interruptedPart = ({ message, reason, cause }: Fields): Part => ({
  type: 'error',
  message: string(message) ?? '',
  reason: string(reason) ?? 'error',
  cause: string(cause),
})

/** Text continues the last block of its kind; a step in between starts a new one. */
export function appendText(parts: Part[], type: 'text' | 'reasoning', value: unknown): Part[] {
  const delta = string(value)
  const last = parts.at(-1)

  if (!delta) return parts

  return last?.type === type
    ? [...parts.slice(0, -1), { ...last, text: last.text + delta }]
    : [...parts, { type, text: delta }]
}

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
  const { sender, sourceSessionId, replyTo, requestId } = metadata ?? {}

  return {
    id,
    role,
    from: sender?.type,
    sender: sender && { id: sourceSessionId ?? sender.id, name: sender.displayName },
    reply: replyTo && { id: replyTo.id, author: replyTo.authorName, text: replyTo.text },
    requestId,
    at: Date.parse(metadata?.sentAt ?? createdAt ?? '') || 0,
    parts: parts.flatMap(storedParts),
  }
}
