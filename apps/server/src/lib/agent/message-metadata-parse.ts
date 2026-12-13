import { trustedAvatarURL } from '../identity/avatar-url'

export type WorkReference =
  { kind: 'bot'; id: string; addressed?: true } | { kind: 'flow' | 'code' | 'project'; id: string }

/** Server-authored attribution. Never derive authorization from these fields. */
export type MessageMetadata = {
  version: 1
  sender: {
    type: 'user' | 'agent' | 'system'
    id: string
    displayName: string
    email?: string
    avatarURL?: string
    agentRuntime?: string
    /** An agent token's message: the user it acts for. `id` is then the token's. */
    onBehalfOf?: { id: string; displayName: string }
  }
  /** Self-reported by the sender's registered Desktop; never proof of anything. */
  device?: MessageDevice
  source: (typeof SOURCES)[number]
  sentAt: string
  decision?: {
    requestId: string
    answeredBy: string
    question: string
    body?: string
    options: string[]
    answers: { question: string; answer: string }[]
  }
  sourceSessionId?: string
  resourceUrl?: string
  /**
   * The message this one replies to. Third-party text, so never inside the JSON block.
   * `id` is the original's in the same chat, for a channel reply.
   */
  replyTo?: { id?: string; authorName: string; text: string }
  /** Ngertiin's record of a person's answer to card `requestId`; `answeredIn` if in the Inbox. */
  requestId?: string
  answeredIn?: 'inbox'
  /** A Discord or Slack author with no verified Ngertiin identity: the body is fenced for the model. */
  unattested?: true
  /** The stored CLI or agent token that sent it, for audit. */
  cliTokenId?: string
  /** Team members it @mentions, resolved by the server from the composer's chips. */
  mentions?: MessageMention[]
  /** Stable references only. Resolve permissions again before following any of them. */
  references?: WorkReference[]
  /** Internal delivery cursor for group posts. Excluded from attributed model input. */
  replyAgentId?: string
  /** A channel's wake notice: the newest post it brings, for the line people see. */
  channelPost?: ChannelPostPreview
}

/**
 * The newest post a channel's wake notice brings: who posted it, its first line
 * (or its file's name), and how many others came with it. Members' words, so the
 * model gets them fenced in the notice's body, never as metadata.
 */
export type ChannelPostPreview = {
  id: string
  sender: Pick<
    MessageMetadata['sender'],
    'type' | 'id' | 'displayName' | 'avatarURL' | 'agentRuntime'
  >
  text: string
  more: number
}

export type MessageMention = { id: string; displayName: string }

/** Who a turn no person typed is from: a Trigger, a channel, GitHub, or Ngertiin itself. */
export function systemSender(
  id: string,
  displayName: string,
  resourceUrl?: string,
): MessageMetadata {
  return {
    version: 1,
    sender: { type: 'system', id, displayName },
    source: 'agent.resource',
    ...(resourceUrl ? { resourceUrl } : {}),
    sentAt: new Date().toISOString(),
  }
}

const SOURCES = ['ngertiin', 'slack', 'discord', 'lark', 'agent.thread', 'agent.resource'] as const
const UNATTESTED = new Set<string>(['discord', 'slack']) // Bridges with unverified authors.

export type MessageDevice = { label: string; platform: string }

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value !== ''

function parseMentions(value: unknown): MessageMention[] | undefined {
  if (!Array.isArray(value)) return undefined
  const mentions = value.flatMap((item: Partial<MessageMention> | null) =>
    item && nonEmpty(item.id) && nonEmpty(item.displayName)
      ? [{ id: item.id, displayName: item.displayName }]
      : [],
  )

  return mentions.length > 0 ? mentions : undefined
}

function parseReferences(value: unknown): WorkReference[] | undefined {
  if (!Array.isArray(value)) return
  const references: WorkReference[] = []

  for (const item of value.slice(0, 20) as (Partial<WorkReference> | null)[]) {
    if (!item || !nonEmpty(item.id) || !/^[A-Za-z0-9_-]{1,128}$/.test(item.id)) continue
    const { kind, id } = item

    if (kind === 'bot')
      references.push({ kind, id, ...(item.addressed === true ? { addressed: true } : {}) })
    else if (kind === 'flow' || kind === 'code' || kind === 'project') references.push({ kind, id })
  }

  return references.length ? references : undefined
}

const SENDER_TYPES = ['user', 'agent', 'system'] as const

function parseChannelPost(value: unknown): ChannelPostPreview | undefined {
  const p = (value ?? {}) as Partial<ChannelPostPreview>
  const s = p.sender

  if (!nonEmpty(p.id) || typeof p.text !== 'string' || !Number.isInteger(p.more)) return undefined
  if (!s || !SENDER_TYPES.includes(s.type) || !nonEmpty(s.id) || typeof s.displayName !== 'string')
    return undefined

  return {
    id: p.id,
    sender: {
      type: s.type,
      id: s.id,
      displayName: s.displayName,
      ...(trustedAvatarURL(s.avatarURL) ? { avatarURL: s.avatarURL } : {}),
      ...(nonEmpty(s.agentRuntime) ? { agentRuntime: s.agentRuntime } : {}),
    },
    text: p.text,
    more: Math.max(0, p.more!),
  }
}

function parseDevice(value: unknown): MessageDevice | undefined {
  if (!value || typeof value !== 'object') return undefined
  const d = value as Partial<MessageDevice>

  if (!nonEmpty(d.label) || typeof d.platform !== 'string') return undefined

  return { label: d.label, platform: d.platform }
}

export function parseMessageMetadata(value: unknown): MessageMetadata | undefined {
  if (!value || typeof value !== 'object') return undefined
  const m = value as Partial<MessageMetadata>

  if (m.version !== 1 || !m.source || !SOURCES.includes(m.source)) return undefined
  const onBehalfOf =
    m.source === 'ngertiin' && nonEmpty(m.sender?.onBehalfOf?.id)
      ? { id: m.sender.onBehalfOf.id, displayName: m.sender.onBehalfOf.displayName || '' }
      : undefined
  const senderType =
    m.source === 'agent.thread' || onBehalfOf
      ? 'agent'
      : m.source === 'agent.resource'
        ? 'system'
        : 'user'

  if (!m.sender || m.sender.type !== senderType || !nonEmpty(m.sender.id)) return undefined
  if (m.source === 'agent.thread' && !nonEmpty(m.sourceSessionId)) return undefined
  if (
    typeof m.sender.displayName !== 'string' ||
    typeof m.sentAt !== 'string' ||
    !Number.isFinite(Date.parse(m.sentAt))
  )
    return undefined

  const device = parseDevice(m.device)
  const mentions = m.source === 'ngertiin' ? parseMentions(m.mentions) : undefined
  const references = m.source === 'ngertiin' ? parseReferences(m.references) : undefined
  const channelPost =
    m.source === 'agent.resource' && m.sender.id.startsWith('channel:')
      ? parseChannelPost(m.channelPost)
      : undefined
  const replyTo =
    m.replyTo && nonEmpty(m.replyTo.authorName) && nonEmpty(m.replyTo.text)
      ? {
          ...(nonEmpty(m.replyTo.id) ? { id: m.replyTo.id } : {}),
          authorName: m.replyTo.authorName,
          text: m.replyTo.text,
        }
      : undefined

  return {
    version: 1,
    sender: {
      type: senderType,
      id: m.sender.id,
      displayName: m.sender.displayName,
      ...(m.source === 'agent.thread' && nonEmpty(m.sender.agentRuntime)
        ? { agentRuntime: m.sender.agentRuntime }
        : {}),
      ...(nonEmpty(m.sender.email) ? { email: m.sender.email } : {}),
      ...(trustedAvatarURL(m.sender.avatarURL) ? { avatarURL: m.sender.avatarURL } : {}),
      ...(onBehalfOf ? { onBehalfOf } : {}),
    },
    ...(device ? { device } : {}),
    source: m.source,
    sentAt: m.sentAt,
    ...(m.source === 'agent.resource' &&
    m.sender.id.startsWith('ngertiin:decision') &&
    m.decision &&
    typeof m.decision.question === 'string' &&
    typeof m.decision.answeredBy === 'string' &&
    typeof m.decision.requestId === 'string' &&
    Array.isArray(m.decision.answers) &&
    Array.isArray(m.decision.options)
      ? { decision: m.decision }
      : {}),
    ...(m.source === 'agent.thread' ? { sourceSessionId: m.sourceSessionId } : {}),
    ...(m.source === 'agent.resource' && nonEmpty(m.resourceUrl)
      ? { resourceUrl: m.resourceUrl }
      : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(m.source === 'ngertiin' && nonEmpty(m.requestId)
      ? {
          requestId: m.requestId,
          ...(m.answeredIn === 'inbox' ? { answeredIn: m.answeredIn } : {}),
        }
      : {}),
    ...(m.unattested === true && UNATTESTED.has(m.source) ? { unattested: true as const } : {}),
    ...(nonEmpty(m.cliTokenId) ? { cliTokenId: m.cliTokenId } : {}),
    ...(mentions ? { mentions } : {}),
    ...(references ? { references } : {}),
    ...(channelPost ? { channelPost } : {}),
  }
}
