import { tool } from 'ai'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { getConversationBySessionId } from '@/lib/agent/db'
import { verifiedTurn } from '@/lib/agent/verified-turn'
import { proactiveRoutineFilter } from '@/lib/agent/proactive'
import {
  activeWatches,
  createWatch,
  deleteWatch,
  watchFilterSchema,
  watchView,
  WATCH_MAX_DAYS,
} from '@/lib/agent/proactive-watches'
import { labelField } from '@/lib/agent/tools-skilled/labeling'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { requireBoard, workspaceBoard } from '@/lib/agent/workspace-board-store'
import { goalsRunBy, workspaceGoals } from '@/lib/agent/workspace-goals'
import { AppError } from '@/lib/errors'
import { composioAccounts, receivingBot } from '@/lib/proactive-mail'

import { previewRunStreamId } from '../run-frame-bridge'

import type { PreviewToolContext } from '../preview-tool-context'
import type { WatchFilter } from '@/lib/agent/proactive-watches'

/** The caller's own proactive Bot: watches filter that Bot's signals only. */
async function watchingBot(ctx: PreviewToolContext) {
  const conversation = await getConversationBySessionId(ctx.sessionId)

  if (
    !conversation?.avatar ||
    conversation.archivedAt ||
    conversation.kind ||
    conversation.teamId !== ctx.teamId ||
    conversation.userId !== ctx.userId
  )
    throw new AppError(404, 'not_found', 'Conversation not found')
  const routine = await agentTriggers().findOne(
    {
      ...proactiveRoutineFilter(ctx.teamId, ctx.userId, ctx.sessionId),
      enabled: true,
    },
    { projection: { _id: 1 } },
  )

  if (!routine)
    throw new AppError(400, 'not_proactive_bot', 'Watches need this Bot’s proactive check-ins turned on')

  return { teamId: ctx.teamId, ownerId: ctx.userId, sessionId: ctx.sessionId }
}

const outOfScope = (what: string) =>
  new AppError(403, 'watch_out_of_scope', `${what} is not one this Bot can watch`)

/** A watch may only point at something the Bot already hears about or the owner can read. */
export async function assertWatchScope(scope: { teamId: string; ownerId: string; sessionId: string }, filter: WatchFilter) {
  switch (filter.source) {
    case 'email': {
      for (const account of await composioAccounts({ toolkit: 'gmail', teamId: scope.teamId }))
        if ((await receivingBot(account))?.bot.sessionId === scope.sessionId) return
      throw outOfScope('Email without a connected Gmail account for this Bot')
    }
    case 'card': {
      const card = await workspaceBoard().findOne({
        _id: filter.cardId,
        teamId: scope.teamId,
        archivedAt: { $eq: null },
      })

      if (!card) throw outOfScope('This card')
      await requireBoard(scope, card.boardId).catch(() => {
        throw outOfScope('This card')
      })

      return
    }
    case 'goal':
      if (!(await workspaceGoals().findOne({ ...goalsRunBy(scope), _id: filter.goalId }, { projection: { _id: 1 } })))
        throw outOfScope('This Goal')

      return
    case 'routine':
      if (
        !ObjectId.isValid(filter.triggerId) ||
        !(await agentTriggers().findOne(
          { _id: new ObjectId(filter.triggerId), teamId: scope.teamId, userId: scope.ownerId },
          { projection: { _id: 1 } },
        ))
      )
        throw outOfScope('This Routine')

      return
    case 'meeting':
      return
  }
}

export function watchTools(ctx: PreviewToolContext) {
  return {
    watch_create: tool({
      description:
        'Keep an eye on something the user cares about: an email sender, subject or thread, a Board card, a Goal you run, a Routine, or a meeting by title. A watch makes matching events reach your proactive check sooner; with an email watch, other new mail waits for the next scheduled check. Use severity alert only when the user wants to be woken at night; until the user confirms it under Watching in your Proactive check-ins Routine, it only works inside active hours. In a human turn, tell the person what you are watching. In a proactive turn the server records the notice for the Chief.',
      inputSchema: z.strictObject({
        label: labelField,
        filter: watchFilterSchema,
        reason: z.string().trim().min(1).max(200),
        severity: z.enum(['alert', 'info']).optional(),
        expires_in_days: z.number().int().min(1).max(WATCH_MAX_DAYS).optional(),
      }),
      execute: async ({ filter, reason, severity, expires_in_days }) => {
        const scope = await watchingBot(ctx)

        await assertWatchScope(scope, filter)
        if (!ctx.turnKey) throw outOfScope('This turn')
        const turn = await verifiedTurn(
          scope,
          await previewRunStreamId(ctx),
          ctx.userId,
          ctx.turnKey,
        )

        if (!turn) throw outOfScope('This turn')
        const streamId = turn.sourceStreamId
        const watch = await createWatch({
          teamId: scope.teamId,
          ownerId: scope.ownerId,
          botSessionId: scope.sessionId,
          filter,
          reason,
          ...(severity ? { severity } : {}),
          ...(expires_in_days ? { expiresInDays: expires_in_days } : {}),
          streamId,
          autonomous: turn.kind === 'proactive',
        })
        const view = watchView(watch)

        return {
          watch_id: view.id,
          expires_at: view.expiresAt,
          needs_confirmation: view.needsConfirmation,
          ...(view.needsConfirmation && turn.kind === 'ordinary'
            ? {
                next: 'Tell the user to press Confirm under Watching in your Proactive check-ins Routine (not the watched Routine); until then this watch works only inside active hours.',
              }
            : {}),
        }
      },
    }),
    watch_list: tool({
      description: 'List what you are watching for the user.',
      inputSchema: z.strictObject({ label: labelField }),
      execute: async () => {
        const scope = await watchingBot(ctx)

        return { watches: (await activeWatches(scope.sessionId)).map(watchView) }
      },
    }),
    watch_delete: tool({
      description: 'Stop a watch, for example when the user no longer needs it.',
      inputSchema: z.strictObject({ label: labelField, watch_id: z.string() }),
      execute: async ({ watch_id }) => deleteWatch((await watchingBot(ctx)).sessionId, watch_id),
    }),
  }
}
