import { botOf, byId } from '../chat/bots'

import type { AgentConversation, AgentInputRequest } from '../../../../web/src/api/agent-types'

export const SNOOZE_MS = 60 * 60 * 1000
// Waits that carry choices the permission route cannot express.
const CHAT_ONLY = ['authorization-rule', 'permission-grant']

/** A waiting command, as `GET /agent/conversations/:id/permissions` lists it. */
export type PendingPermission = {
  waitId: string
  /** `other` when it is not a shell command. */
  kind: string
  title: string
  /** Absent when the server could not read it. */
  command?: string
  truncated?: true
  askedAt: string
  expiresAt: string
}

export type SignInAccount = {
  id: string
  revision: number
  version: number
  name: string
  maskedUsername: string
}

/** A website sign-in, as `GET /teams/:id/credential-access` lists it, with its team. */
export type SignIn = {
  id: string
  teamId: string
  sessionId: string
  revision: number
  bot: string
  work: string
  routine: boolean
  purpose: string
  origin: string
  loginUrl: string
  /** The trusted Mac that signs in, and whether it is ready to. */
  device: string
  available: boolean
  status: 'pending' | 'approved' | 'executing'
  createdAt: string
  expiresAt: string
  accounts: SignInAccount[]
}

export type Decision = {
  /** `permission:<waitId>`, `question:<id>` or `signin:<id>`. */
  key: string
  source: 'question' | 'plan' | 'command' | 'signin' | 'secret' | 'other'
  sessionId: string
  teamId: string
  bot: { name: string; avatar?: string; background?: string }
  title: string
  detail?: string
  askedAt: number
  expiresAt?: number
  destructive: boolean
  swipe: { approve: boolean; deny: boolean; snooze: boolean }
  request?: AgentInputRequest
  permission?: PendingPermission
  signIn?: SignIn
}

export type Sources = {
  conversations: AgentConversation[]
  permissions: Record<string, PendingPermission[]>
  signIns: SignIn[]
}

type Reply = { choices?: string[]; text?: string }
export type Choice =
  /** A sign-in with several accounts names one. */
  | { kind: 'approve'; account?: SignInAccount }
  /** The reason goes along only when a question is dismissed. */
  | { kind: 'deny'; reason?: string }
  /** For one hour. */
  | { kind: 'snooze' }
  /** For a question; `questions` when it asks several at once. */
  | ({ kind: 'reply' } & Reply & { questions?: Reply[] })

// Only makes approving slower. It never decides anything.
const DESTRUCTIVE = [
  /(^|[\s;&|("'`/])(rm|rmdir|shred|mkfs|dd|truncate)\s/i,
  /\b(drop|truncate)\s+(table|database|schema|index|collection)\b|\bdelete\s+from\b/i,
  // Not `docker run --rm`, which only cleans up after itself.
  /\b(kubectl|docker|gh|aws|gcloud|az)\b.*(?<!--)\b(delete|rm|terminate)\b/i,
  /\b(docker|podman)\b.*\b(prune|down\b.*\s(-v|--volumes))\b/i,
  /\b(terraform\s+destroy|helm\s+(uninstall|delete)|migrate\s+reset|flushall|flushdb|dropdatabase)\b/i,
  /\bfind\b.*\s-delete\b/i,
  /\bgit\s+push\b.*\s(--force\S*|-f|--delete|-d|--mirror|\+\S+|:\S+)(\s|$)/i,
  /\bgit\s+(reset\s+--hard|branch\s+-D|restore|stash\s+(drop|clear))(\s|$)/i,
  /\bgit\s+clean\s+-\S*f/i,
  /\bgit\s+checkout\s+(\S+\s+)?--(\s|$)/i,
]

export const isDestructive = (command: string): boolean =>
  DESTRUCTIVE.some((pattern) => pattern.test(command))

/** Soonest expiry first, then oldest. */
export const byUrgency = (a: Decision, b: Decision): number =>
  (a.expiresAt ?? Infinity) === (b.expiresAt ?? Infinity)
    ? a.askedAt - b.askedAt
    : (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity)

/** A secret or a connection is given in its own card; the server refuses it as an answer. */
function sourceOf(request: AgentInputRequest): Decision['source'] {
  const { category, options, questions, secretName } = request

  if (request.planId) return 'plan'
  if (request.skillImport) return 'other'
  if (category === 'integration')
    return request.providers?.length || request.credentials?.length ? 'secret' : 'question'
  if (category === 'credential')
    return !secretName && options?.length && !questions?.length ? 'question' : 'secret'

  return 'question'
}

type From = Pick<Decision, 'sessionId' | 'teamId' | 'bot'>

function ofRequest(from: From, request: AgentInputRequest): Decision {
  const source = sourceOf(request)

  return {
    ...from,
    key: `question:${request.id}`,
    source,
    title: request.question,
    detail: request.body,
    askedAt: Date.parse(request.askedAt),
    destructive: false,
    swipe: { approve: source === 'plan', deny: true, snooze: source === 'question' },
    request,
  }
}

function ofPermission(from: From, permission: PendingPermission): Decision {
  const { command, title } = permission
  const destructive = isDestructive(command ?? title)

  return {
    ...from,
    key: `permission:${permission.waitId}`,
    source: 'command',
    title,
    askedAt: Date.parse(permission.askedAt),
    expiresAt: Date.parse(permission.expiresAt),
    destructive,
    swipe: {
      approve: !!command && !permission.truncated && !destructive,
      deny: true,
      snooze: false,
    },
    permission,
  }
}

function ofSignIn(from: From, signIn: SignIn): Decision {
  return {
    ...from,
    key: `signin:${signIn.id}`,
    source: 'signin',
    title: signIn.origin,
    detail: signIn.purpose,
    askedAt: Date.parse(signIn.createdAt),
    expiresAt: Date.parse(signIn.expiresAt),
    destructive: false,
    // Face ID comes first, so approving takes the button.
    swipe: { approve: false, deny: true, snooze: false },
    signIn,
  }
}

/** Everything that waits for this person, most urgent first. */
export function mergeDecisions(
  { conversations, permissions, signIns }: Sources,
  now: number,
): Decision[] {
  const rows = byId(conversations)
  const botFor = (row: AgentConversation | undefined) => {
    const bot = row && (botOf(row, rows) ?? row)

    return { name: bot?.title ?? '', avatar: bot?.avatar, background: bot?.avatarBackground }
  }
  const decisions = conversations.flatMap((row) => {
    // A shared conversation asks its owner.
    if (row.isOwner === false) return []
    const { sessionId, teamId = '' } = row
    const from = { sessionId, teamId, bot: botFor(row) }
    const requests = (row.inputRequests ?? []).filter(
      ({ status, snoozedUntil }) =>
        status === 'open' && !(snoozedUntil && Date.parse(snoozedUntil) > now),
    )
    const chatOnly = (row.runtimeState?.requests ?? []).filter(({ kind }) =>
      CHAT_ONLY.includes(kind),
    )

    return [
      ...requests.map((request) => ofRequest(from, request)),
      ...(permissions[sessionId] ?? []).map((permission) => ofPermission(from, permission)),
      ...chatOnly.map(({ waitId, label, createdAt }): Decision => ({
        ...from,
        key: `permission:${waitId}`,
        source: 'other',
        title: label ?? '',
        askedAt: createdAt,
        destructive: false,
        swipe: { approve: false, deny: false, snooze: false },
      })),
    ]
  })
  const logins = signIns
    .filter(({ status }) => status === 'pending')
    .map((signIn) => {
      const { sessionId, teamId } = signIn
      const bot = { ...botFor(rows.get(sessionId)), name: signIn.bot }

      return ofSignIn({ sessionId, teamId, bot }, signIn)
    })

  return [...decisions, ...logins]
    .filter(({ expiresAt }) => expiresAt === undefined || expiresAt > now)
    .sort(byUrgency)
}

type Call = { path: string; body: Record<string, unknown> }

/** The call that sends an answer, or null when this card has no such answer. */
export function answerCall(decision: Decision, choice: Choice, now: number): Call | null {
  const { sessionId, teamId, source, request, permission, signIn } = decision
  const inTeam = (path: string) =>
    `/agent/conversations/${encodeURIComponent(sessionId)}/${path}?teamId=${encodeURIComponent(teamId)}`

  if (permission) {
    if (choice.kind !== 'approve' && choice.kind !== 'deny') return null

    return {
      path: inTeam(`permissions/${encodeURIComponent(permission.waitId)}`),
      body: { decision: choice.kind === 'approve' ? 'approved' : 'rejected' },
    }
  }
  if (signIn) return signInCall(signIn, choice)
  if (!request) return null
  const at = (action: string) => inTeam(`decisions/${encodeURIComponent(request.id)}/${action}`)

  if (choice.kind === 'snooze')
    return { path: at('snooze'), body: { until: new Date(now + SNOOZE_MS).toISOString() } }

  return requestCall(source, request, choice, at)
}

function requestCall(
  source: Decision['source'],
  request: AgentInputRequest,
  choice: Exclude<Choice, { kind: 'snooze' }>,
  at: (action: string) => string,
): Call | null {
  const { kind } = choice
  const answer = (body: Record<string, unknown>) => ({
    path: at('answer'),
    body: {
      ...body,
      // The server refuses an answer to a version this person did not see.
      expected: { category: request.category, version: request.updatedAt ?? request.askedAt },
    },
  })

  // The server takes these exact words, whatever language the card is in.
  if (source === 'plan' && kind !== 'reply')
    return answer({ choices: [kind === 'approve' ? 'Approve' : 'Reject'] })
  if (kind === 'deny') {
    if (request.skillImport) return answer({ skillInstall: 'cancel' })
    const { reason } = choice

    return { path: at('resolve'), body: { resolution: 'dismissed', ...(reason ? { reason } : {}) } }
  }
  if (source !== 'question' || kind !== 'reply') return null
  const { choices, text, questions } = choice

  return answer({ choices, text, questions })
}

function signInCall({ id, teamId, revision, accounts }: SignIn, choice: Choice): Call | null {
  const at = (action: string) =>
    `/teams/${encodeURIComponent(teamId)}/credential-access/${encodeURIComponent(id)}/${action}`

  if (choice.kind === 'deny') return { path: at('deny'), body: { revision } }
  if (choice.kind !== 'approve') return null
  const account = choice.account ?? (accounts.length === 1 ? accounts[0] : undefined)

  if (!account) return null
  const { id: credentialId, revision: credentialRevision, version } = account

  return { path: at('approve'), body: { revision, credentialId, credentialRevision, version } }
}
