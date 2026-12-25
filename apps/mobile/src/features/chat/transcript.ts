// The reply while it runs: what each live event does to the messages of a chat.
import {
  appendText,
  fields,
  fromStored,
  interruptedPart,
  list,
  steeringPart,
  string,
  textPart,
  toolPart,
} from './stored'

import type { Message, Part, ToolPart } from './stored'
import type { AgentPersistedMessage } from '../../../../web/src/api/agent-types'
import type { TurnEvent } from '../../api/turn'

export { fromStored } from './stored'
export type { Message, Part } from './stored'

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
