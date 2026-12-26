// What a chat shows, made from what the server stores, what runs now and what is not sent yet.
import { replaceEqualDeep } from '@tanstack/react-query'

import { copy } from '../../copy'

import { faceFrom } from './bots'

import type { Draft } from './outbox'
import type { Message, Part } from './transcript'
import type { Post } from './types'
import type { AgentTimelineEvent } from '../../../../web/src/api/agent-timeline-types'
import type { FaceOf } from '../../kit/face'

type Person = { id: string; name: string }
type Notice = Extract<Part, { type: 'notice' }>

export type People = {
  viewer: Person
  /** The viewer owns the conversation. */
  owner: boolean
  /** Who replies here. A chat has none: there everyone posts. */
  agent?: Person & { face: FaceOf }
  bots: ReadonlyMap<string, Person & { face: FaceOf }>
}

const IMPORTED = '[Imported conversation history — '

const noticePost = (id: string, notice: Omit<Notice, 'type'>): Post => ({
  id,
  role: 'assistant',
  mine: false,
  at: notice.at,
  parts: [{ type: 'notice', ...notice }],
})

/** Its words are for the Bot, so only what happened is told. */
function systemPost({ id, at, sender }: Message, { agent }: People): Post[] {
  const from = sender?.id ?? ''

  if (from.startsWith('ngertiin:decision')) return [noticePost(id, { code: 'decision', at })]
  if (from === 'ngertiin:chat') return [noticePost(id, { code: 'owner', at })]

  return agent ? [noticePost(id, { code: 'other', at })] : []
}

function postOf(message: Message, people: People): Post[] {
  const { role, from, sender, parts } = message
  const { viewer, owner, agent, bots } = people

  if (from === 'system') return systemPost(message, people)
  if (!parts.length) return []
  if (role === 'assistant') return [{ ...message, mine: false, sender: agent }]
  if (!sender) {
    const [first] = parts

    if (!agent && !(first.type === 'text' && first.text.startsWith(IMPORTED))) return []

    return [{ ...message, mine: owner && agent !== undefined }]
  }
  const face = bots.get(sender.id)?.face ?? { avatar: sender.id }

  return [
    {
      ...message,
      mine: from === 'user' && sender.id === viewer.id,
      sender: from === 'agent' ? { ...sender, face } : sender,
    },
  ]
}

function noticeOf(event: AgentTimelineEvent, bots: People['bots']): Omit<Notice, 'type'> | null {
  const { kind: code, turns, delegation } = event
  const at = Date.parse(event.at)

  if (code === 'permission_not_granted') {
    if (event.outcome === 'expired') return { code: 'permissionExpired', at }
    if (event.outcome === 'denied') return { code: 'permissionDenied', at }

    return null
  }
  if (code === 'agents_paused') return { code, count: turns, at }
  if (code === 'delegated') {
    const face = (person: NonNullable<typeof delegation>['from']) =>
      bots.get(person.sessionId)?.face ??
      (person.avatar
        ? faceFrom(person.sessionId, person.avatar, person.avatarBackground)
        : undefined)

    return {
      fromFace: delegation && face(delegation.from),
      toFace: delegation && face(delegation.to),
      code,
      name: delegation?.from.title,
      target: delegation?.to.title,
      sessionId: delegation?.to.sessionId,
      at,
    }
  }
  if (code === 'runtime_moved' && event.to?.label) return { code, target: event.to.label, at }
  if (code === 'runtime_fallback_stopped') return { code, at }
  if (code === 'settings_changed' && event.settings?.length) {
    const target = event.settings
      .map((s) => s.to?.name)
      .filter(Boolean)
      .join(' · ')

    return { code, target, at }
  }
  if (code === 'conversation_forked' || code === 'message_edited')
    return { code, sessionId: event.forkSessionId, at }
  if ((code === 'participant_invited' || code === 'participant_removed') && event.target?.name) {
    const left = code === 'participant_removed' && event.actor?.id === event.target.id

    return { code: left ? 'participant_left' : code, name: event.target.name, at }
  }
  if (code !== 'agent_reply_failed') return null
  const { agentId } = event

  return { code, name: bots.get(agentId ?? '')?.name, sessionId: agentId, at }
}

/** `whole`: no older message is missing, so the first lines have their place too. */
export function postsOf(
  messages: readonly Message[],
  people: People,
  events: readonly AgentTimelineEvent[] = [],
  whole = false,
): Post[] {
  const written = messages.flatMap((message) => postOf(message, people))
  const own = new Set(written.filter(({ mine }) => mine).map(({ id }) => id))
  const posts = written.map((post) =>
    post.reply?.id && own.has(post.reply.id)
      ? { ...post, reply: { ...post.reply, author: copy().chat.you } }
      : post,
  )
  const from = whole ? 0 : (posts.find(({ at }) => at > 0)?.at ?? Infinity)
  const lines = events
    .flatMap((event) => {
      const notice = noticeOf(event, people.bots)
      const id = `${event.kind}:${event.at}:${notice?.sessionId ?? ''}`

      return notice && notice.at >= from ? [noticePost(id, notice)] : []
    })
    .sort((a, b) => a.at - b.at)

  // The server's order of messages stays, even where two clocks disagree.
  const placed = posts.flatMap((post) => {
    const until = lines.findIndex(({ at }) => at >= post.at)

    return post.at > 0 ? [...lines.splice(0, until < 0 ? lines.length : until), post] : [post]
  })

  return [...placed, ...lines]
}

/** Puts a turn in its place. Once it has ended, the stored copy of its reply counts. */
export function withTurn(
  history: Message[],
  turn: { messages: Message[]; ended: boolean } | undefined,
): Message[] {
  if (!turn?.messages.length) return history
  const { messages, ended } = turn
  const own = new Set(messages.map(({ id }) => id))
  const stored = new Set(history.map(({ id }) => id))

  if (ended && messages.every(({ id }) => stored.has(id))) return history
  const from = history.findIndex(({ id }) => own.has(id))
  const to = history.findLastIndex(({ id }) => own.has(id))

  return from < 0
    ? [...history, ...messages]
    : [...history.slice(0, from), ...messages, ...history.slice(to + 1)]
}

/** The files stay in `draft`: they have no place on the server yet. */
export const draftPost = (draft: Draft, viewer: Person): Post => ({
  id: draft.id,
  role: 'user',
  from: 'user',
  sender: viewer,
  mine: true,
  reply: draft.reply,
  at: draft.at,
  parts: draft.text ? [{ type: 'text', text: draft.text }] : [],
  draft,
})

/** `next` with the objects of `old` wherever nothing changed, so that a list redraws only the rest. */
export function sameObjects(old: Post[], next: Post[]): Post[] {
  const known = new Map(old.map((post) => [post.id, post]))
  const posts = next.map((post) => replaceEqualDeep(known.get(post.id), post))

  return posts.length === old.length && posts.every((post, i) => post === old[i]) ? old : posts
}

/** The server counts every post of a chat, and in a Task every reply. */
export function firstUnread(
  posts: readonly Post[],
  { activitySeq = 0, readSeq = 0 }: { activitySeq?: number; readSeq?: number },
  task: boolean,
): string | undefined {
  const count = activitySeq - readSeq
  const counted = posts.filter(
    ({ role, parts: [part] }) => part.type !== 'notice' && (!task || role === 'assistant'),
  )

  return count > 0 ? counted.slice(-count).find(({ mine }) => !mine)?.id : undefined
}
