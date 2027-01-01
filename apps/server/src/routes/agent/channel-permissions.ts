import { z } from 'zod'

import { getConversationBySessionId, recordAgentEvent } from '@/lib/agent/db'
import { getLiveTurn } from '@/lib/agent/live-turn'
import {
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { nativeOperation } from '@/lib/claude-code-preview/preview-tools/native-control'
import { AppError } from '@/lib/errors'

import { requireTeam } from './channel-route-helpers'
import { assertConversationSendable } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

const path = '/conversations/:sessionId/agents/:agentSessionId/permissions/:waitId'
const decision = z.strictObject({
  decision: z.enum(['approved', 'rejected']),
  liveControl: z.literal(true).optional(),
})

// The channel is a view onto a single owner's live request, never a copy of the Bot transcript.
async function current(c: Context<{ Variables: AuthVariables }>) {
  if (!c.get('sessionId')) throw new AppError(403, 'forbidden', 'Sign in to review a request.')
  const userId = c.get('userId')
  const teamId = await requireTeam(c)
  const channelId = c.req.param('sessionId')
  const sessionId = c.req.param('agentSessionId')
  const requested = c.req.param('waitId')

  if (!channelId || !sessionId || !requested) return null
  const lookup = requested === 'live-control' && c.req.method === 'GET'
  const control = lookup || requested.startsWith('ngertiin-')

  if (
    !lookup &&
    !z
      .string()
      .uuid()
      .safeParse(control ? requested.slice('ngertiin-'.length) : requested).success
  )
    return null
  const bot = await getConversationBySessionId(sessionId)
  const context = bot?.claudeCodePreviewContext

  if (
    !bot?.avatar ||
    bot.archivedAt ||
    bot.kind === 'channel' ||
    bot.userId !== userId ||
    bot.teamId !== teamId ||
    context?.activeChannelId !== channelId ||
    !context.activeTurnKey ||
    !context.activeTurnStreamId ||
    context.activeTurnKind !== 'ordinary'
  )
    return null
  const channel = await assertConversationSendable(channelId, userId, teamId)

  if (
    channel?.kind !== 'channel' ||
    channel.archivedAt ||
    !channel.agentSessionIds?.includes(sessionId)
  )
    return null
  // A channel reader can discover a pending operation without downloading
  // the Bot's conversation. A decision always names the exact returned ID.
  const waits = await listPendingPreviewWaits(userId, sessionId)
  const wait = waits.find((item) =>
    lookup ? item.liveControl === true : item.waitId === requested,
  )

  if (!wait) return null
  const { waitId } = wait
  const turn = await getLiveTurn(userId, sessionId)

  if (control) {
    if (wait.kind !== 'authorization-rule' || !wait.liveControl || !wait.expiresAt) return null
    const tool = turn?.parts.find((item) => item.type === 'tool' && item.id === waitId)

    if (tool?.type !== 'tool' || tool.name !== 'local_cua' || tool.output !== undefined) return null
    const operation = nativeOperation.safeParse((tool.input as { app?: unknown } | undefined)?.app)

    // Read only the public operation from the corresponding live frame. The
    // computer keeps the window, button, field contents and local confirmation.
    if (!operation.success) return null

    return {
      userId,
      sessionId,
      waitId,
      preview: { kind: 'computer', waitId, ...operation.data },
    }
  }
  if (wait.kind !== 'agent-permission') return null
  const part = turn?.parts.find((item) => item.type === 'tool' && item.id === wait.ref)

  if (!wait.ref || part?.type !== 'tool' || part.output !== undefined) return null
  const input = part.input as Record<string, unknown> | undefined

  if (part.name === 'channel_post' && input?.channelId !== channelId) return null
  const label = typeof input?.label === 'string' ? input.label.trim().slice(0, 200) : undefined
  const preview =
    part.name === 'channel_post' && typeof input?.text === 'string'
      ? {
          kind: 'post',
          text: input.text,
          attachments: Array.isArray(input.files) ? input.files.length : 0,
        }
      : part.name === 'request_user_decision' && typeof input?.question === 'string'
        ? { kind: 'question', text: input.question }
        : part.name === 'list_bots'
          ? { kind: 'list' }
          : part.name === 'update_self'
            ? { kind: 'profile', text: label }
            : { kind: 'action', text: label }

  return { userId, sessionId, waitId, preview }
}

export function registerChannelPermissions(router: Hono<{ Variables: AuthVariables }>) {
  router.get(path, async (c) => {
    const pending = await current(c)

    c.header('Cache-Control', 'no-store')

    return c.json(pending?.preview ?? null)
  })
  router.post(path, async (c) => {
    const body = decision.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid decision.')
    const pending = await current(c)

    if (!pending || (pending.preview.kind === 'computer') !== Boolean(body.data.liveControl))
      throw new AppError(409, 'expired', 'This request is no longer pending.')
    // Opaque actions require the full review in their own session. A label is not a scope.
    if (body.data.decision === 'approved' && pending.preview.kind === 'action')
      throw new AppError(403, 'forbidden', 'Review this action in the Bot session.')
    const { userId, sessionId, waitId } = pending
    const resolved = await resolvePreviewDecision({
      userId,
      sessionId,
      waitId,
      payload: { decision: body.data.decision },
    })

    if (!resolved) throw new AppError(409, 'expired', 'This request is no longer pending.')
    recordAgentEvent({
      conversationId: sessionId,
      userId,
      event: 'decision.answered',
      data: { requestId: waitId, decision: body.data.decision, via: 'channel' },
    })

    return c.json({ ok: true })
  })
}
