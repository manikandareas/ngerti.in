import { z } from 'zod'

import { projectMoveInput } from '@/lib/agent/projects/contracts'
import { projectMoveOptions } from '@/lib/agent/projects/runtime-move'
import { getReadableConversation } from '@/lib/agent/db'
import {
  moveConversationRuntime,
  runtimeMoveComputerGap,
} from '@/lib/claude-code-preview/conversation-runtime-move'
import { reviewMove } from '@/lib/claude-code-preview/move-review'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { conversationFileSource } from '@/lib/claude-code-preview/runtime-file-source'
import { AppError } from '@/lib/errors'
import { requestClient } from '@/lib/request-origin'

import { buildConversationOwnerMap } from './conversation-view'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { Context } from 'hono'

async function ownedConversation(
  c: Context,
  teamIdCandidate?: string,
  action: 'move' | 'files' = 'move',
) {
  const userId = c.get('userId') as string
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, teamIdCandidate))

  if (!teamId) throw new AppError(404, 'team_not_found', 'Team not found')
  const conversation = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!conversation || conversation.teamId !== teamId)
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (conversation.userId !== userId)
    throw new AppError(
      403,
      'conversation_read_only',
      action === 'move'
        ? 'Only the conversation owner can move it.'
        : 'Only the conversation owner can open runtime files.',
    )

  return { conversation, userId }
}

agent.get('/conversations/:sessionId/file-source', async (c) => {
  const messageId = z.string().min(1).max(256).parse(c.req.query('messageId'))
  const { conversation } = await ownedConversation(c, undefined, 'files')

  c.header('Cache-Control', 'no-store')

  return c.json(await conversationFileSource(conversation, messageId))
})

// Before a move: who would lose reply on the target, and whether the mover can
// give them use of its computer instead, so the app can ask first.
agent.get('/conversations/:sessionId/runtime-move', async (c) => {
  const runtimeId = z.string().min(1).max(200).parse(c.req.query('runtimeId'))
  const { conversation, userId } = await ownedConversation(c)
  const target = await requireRuntimeInstance(conversation.teamId!, runtimeId, userId)
  const { impact } = await reviewMove(conversation, target, userId)
  const gap = await runtimeMoveComputerGap(conversation, userId, runtimeId)

  c.header('Cache-Control', 'no-store')
  const destination = await projectMoveOptions(conversation, runtimeId)
  const names = await buildConversationOwnerMap(conversation.teamId, gap?.needing ?? [])

  return c.json({
    computer: gap?.computer ? { deviceId: gap.computer.deviceId, label: gap.computer.label } : null,
    losing: (gap?.needing ?? []).map((id) => ({ id, name: names.get(id)?.name ?? 'Unknown user' })),
    impact,
    canGrant: !target.local?.privateComputer && (gap?.canGrant ?? false),
    ...(destination ? { projectDestination: destination } : {}),
  })
})

// `grantComputerUse` gives those participants use of the target computer once
// the move lands. Without it (or from a release that predates it) they keep
// reading only, as the move dialog says.
agent.post('/conversations/:sessionId/runtime', async (c) => {
  const body = z
    .object({
      runtimeId: z.string().min(1).max(200),
      // Sent by older Desktop builds. Only the history moves, whatever it says.
      mode: z.enum(['history', 'workspace']).optional(),
      teamId: z.string().optional(),
      grantComputerUse: z.boolean().optional(),
      revision: z.string().length(64).optional(),
      projectMove: projectMoveInput.optional(),
    })
    .strict()
    .parse(await c.req.json())
  const { conversation, userId } = await ownedConversation(c, body.teamId)

  if (body.projectMove && !c.get('sessionId'))
    throw new AppError(403, 'project_account_required', 'Project moves require an account session.')
  if (!body.revision && conversation.runtimeId !== body.runtimeId)
    throw new AppError(
      409,
      'move_review_required',
      'Review this change in the latest app before moving.',
    )
  const moved = await moveConversationRuntime(conversation, body.runtimeId, userId, {
    revision: body.revision,
    grantComputerUse: body.grantComputerUse,
    projectMove: body.projectMove,
    by: {
      actorId: userId,
      via: 'runtime_move',
      client: requestClient((name) => c.req.header(name)),
    },
  })

  return c.json(moved)
})
