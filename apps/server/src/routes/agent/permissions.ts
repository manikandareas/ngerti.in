import { z } from 'zod'

import { getConversationBySessionId, recordAgentEvent } from '@/lib/agent/db'
import { getLiveTurn } from '@/lib/agent/live-turn'
import {
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/permission-timeout'
import { AppError } from '@/lib/errors'
import { notifyPermissionClosed } from '@/lib/push/notify'

import { requireTeam } from './channel-route-helpers'

import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

const COMMAND_MAX = 4_000
const body = z.strictObject({
  decision: z.enum(['approved', 'rejected']),
  liveControl: z.literal(true).optional(),
})
const deadline = (wait: PreviewWait) =>
  wait.expiresAt ?? wait.createdAt + OPENAB_PERMISSION_DECISION_TIMEOUT_MS

export type PendingPermission = {
  waitId: string
  /** ACP tool kind, 'other' when unknown. */
  kind: string
  title: string
  command?: string
  truncated?: true
  askedAt: string
  expiresAt: string
}

function commandOf(input: unknown): string | undefined {
  // A call without arguments reaches the live turn as {}.
  if (!input || typeof input !== 'object' || Object.keys(input).length === 0) return undefined
  const { command } = input as Record<string, unknown>

  if (typeof command === 'string') return command
  if (Array.isArray(command)) return command.map(String).join(' ')

  return JSON.stringify(input, null, 2)
}

/** The commands this person's own turn in this conversation is waiting on. */
export async function pendingPermissions(
  userId: string,
  sessionId: string,
): Promise<PendingPermission[]> {
  const waits = (await listPendingPreviewWaits(userId, sessionId)).filter(
    (wait) => wait.kind === 'agent-permission',
  )

  if (waits.length === 0) return []
  const turn = await getLiveTurn(userId, sessionId)

  return waits
    .filter((wait) => Date.now() < deadline(wait))
    .map((wait) => {
      const part = turn?.parts.find((item) => item.type === 'tool' && item.id === wait.ref)
      const tool = part?.type === 'tool' ? part : undefined
      const command = commandOf(tool?.input)

      return {
        waitId: wait.waitId,
        // The live turn carries no ACP tool kind, so only a shell-shaped input is known.
        kind: (tool?.input as { command?: unknown } | undefined)?.command ? 'execute' : 'other',
        title: tool?.name ?? 'Tool',
        ...(command ? { command: command.slice(0, COMMAND_MAX) } : {}),
        ...(command && command.length > COMMAND_MAX ? { truncated: true as const } : {}),
        askedAt: new Date(wait.createdAt).toISOString(),
        expiresAt: new Date(deadline(wait)).toISOString(),
      }
    })
}

/** False when it was already answered, timed out or superseded. */
export async function answerPermission(args: {
  userId: string
  sessionId: string
  waitId: string
  decision: 'approved' | 'rejected'
  via: 'mobile' | 'notification' | 'desktop'
}): Promise<boolean> {
  const { userId, sessionId, waitId, decision, via } = args
  const pending = await listPendingPreviewWaits(userId, sessionId)

  // Neither a command notification nor a generic approval may grant control.
  const wait = pending.find(
    (item) =>
      item.waitId === waitId &&
      (via === 'desktop'
        ? item.kind === 'authorization-rule' && item.liveControl === true
        : item.kind === 'agent-permission'),
  )

  if (!wait) return false
  const resolved = await resolvePreviewDecision({
    userId,
    sessionId,
    waitId,
    payload: { decision },
    expiresAt: deadline(wait),
  })

  if (!resolved) return false
  // Retire the alert immediately, even when the runtime has not resumed the waiting turn yet.
  notifyPermissionClosed(sessionId, waitId, 'Already answered')
  recordAgentEvent({
    conversationId: sessionId,
    userId,
    event: 'decision.answered',
    data: { requestId: waitId, decision, via },
  })

  return true
}

async function ownConversation(c: Context<{ Variables: AuthVariables }>) {
  if (!c.get('sessionId')) throw new AppError(403, 'forbidden', 'Sign in to review a request.')
  const teamId = await requireTeam(c)
  const sessionId = c.req.param('sessionId') ?? ''
  const conversation = await getConversationBySessionId(sessionId)

  if (conversation?.userId !== c.get('userId') || conversation.teamId !== teamId)
    throw new AppError(404, 'not_found', 'Conversation not found')
  c.header('Cache-Control', 'no-store')

  return { userId: conversation.userId, sessionId }
}

export function registerPermissions(router: Hono<{ Variables: AuthVariables }>) {
  router.get('/conversations/:sessionId/permissions', async (c) => {
    const { userId, sessionId } = await ownConversation(c)

    return c.json({ permissions: await pendingPermissions(userId, sessionId) })
  })
  router.post('/conversations/:sessionId/permissions/:waitId', async (c) => {
    const input = body.safeParse(await c.req.json().catch(() => null))

    if (!input.success) throw new AppError(400, 'invalid_request', 'Invalid decision.')
    const { userId, sessionId } = await ownConversation(c)
    const waitId = c.req.param('waitId')

    const via = input.data.liveControl ? 'desktop' : 'mobile'

    if (
      !(await answerPermission({ userId, sessionId, waitId, via, decision: input.data.decision }))
    )
      throw new AppError(409, 'expired', 'This request is no longer pending.')

    return c.json({ ok: true })
  })
}
