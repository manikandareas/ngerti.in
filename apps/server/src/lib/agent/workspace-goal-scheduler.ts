import { getConversationBySessionId } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { getTeamMembership, signNgertiinToken } from '@/lib/identity'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { HEADLESS_TURN_DEADLINE_MS } from '@/routes/agent/constants'
import { runAgentForTrigger } from '@/routes/agent/trigger-run'

import { systemSender } from './message-metadata'
import { hasPendingUserMessages } from './pending-messages'
import { trackAgentProducer } from './producer-drain'
import { ownerKey, proactiveOwners } from './chief-store'
import { claimAgentRunForSession } from './run-admission'
import { goalGroupForBot } from './workspace-group-goals'
import { goalExecutionScope, settleWorkspaceGoals, workspaceGoals } from './workspace-goals'

import type { AgentConversation } from '@/lib/agent/db'

async function sweep(running: Set<string>, scan: { after?: string }, stopped: () => boolean) {
  const collection = workspaceGoals()
  const now = new Date()
  const cutoff = new Date(now.getTime() - HEADLESS_TURN_DEADLINE_MS - 120_000)

  // Unknown outcomes must be reviewed rather than replayed against the same external systems.
  await collection.updateMany(
    {
      state: 'active',
      $or: [{ 'inFlight.startedAt': { $lt: cutoff } }, { 'report.startedAt': { $lt: cutoff } }],
    },
    {
      $set: {
        workState: 'blocked',
        progress: 'The Goal turn could not be reconciled. Review the conversation before retrying.',
        updatedAt: now,
      },
      $unset: { wake: '', report: '', inFlight: '', evidenceReadyAt: '' },
      $inc: { revision: 1, generation: 1 },
    },
  )
  if (stopped() || running.size >= 3) return
  const due = await collection
    .find({
      ...(scan.after ? { _id: { $gt: scan.after } } : {}),
      state: 'active',
      $or: [{ 'wake.at': { $lte: now } }, { evidenceReadyAt: { $lte: now } }],
      inFlight: { $exists: false },
      report: { $exists: false },
    })
    .sort({ _id: 1 })
    .limit(32)
    .toArray()

  for (const goal of due) {
    if (stopped() || running.size >= 3) return
    // Advance past due Goals that cannot run without changing their wake times.
    scan.after = goal._id
    const instruction = goal.evidenceReadyAt
      ? 'Review the evidence from the assigned Bot in the Group Chat and decide the next step.'
      : goal.wake?.instruction

    if (!instruction) continue
    const { _id, revision, generation } = goal
    const execution = goalExecutionScope(goal)
    const { teamId, sessionId, ownerId } = execution

    if (await hasPendingUserMessages(ownerId, sessionId)) continue
    const target = await getConversationBySessionId(sessionId)

    async function stillAuthorized(current: AgentConversation | null) {
      return (
        current &&
        current.teamId === teamId &&
        current.userId === ownerId &&
        !current.archivedAt &&
        (await getTeamMembership(ownerId, teamId)) &&
        (await canReplyIn(current, ownerId)) &&
        (!goal.coordinator || (await goalGroupForBot(teamId, goal.sessionId, sessionId)))
      )
    }

    if (!target || !(await stillAuthorized(target))) {
      await collection.updateOne(
        { _id, revision, generation, state: 'active' },
        {
          $set: {
            workState: 'blocked',
            updatedAt: now,
            progress: 'The conversation or its access changed. Review the Goal before continuing.',
          },
          $unset: { wake: '', evidenceReadyAt: '' },
          $inc: { revision: 1 },
        },
      )
      continue
    }
    if (
      goal.startedBy === 'bot' &&
      !(await proactiveOwners().findOne({
        _id: ownerKey({ ownerId, teamId: goal.teamId }),
        deliveryVersion: 2,
      }))
    )
      continue
    const release = await claimAgentRunForSession(ownerId, sessionId).catch((error: unknown) => {
      logError('agent.goal.claim_failed', error, { session_id: sessionId })

      return null
    })

    if (!release) continue
    if (stopped()) {
      release()
      break
    }
    const streamId = crypto.randomUUID()
    const match = {
      _id,
      teamId,
      sessionId: goal.sessionId,
      ownerId: goal.ownerId,
      revision,
      generation,
      state: 'active' as const,
      inFlight: { $exists: false },
      report: { $exists: false },
      evidenceReadyAt: goal.evidenceReadyAt ?? { $exists: false },
    }
    const admitted = await collection
      .updateOne(match, {
        $set: { inFlight: { streamId, startedAt: new Date() } },
        ...(goal.evidenceReadyAt ? { $unset: { evidenceReadyAt: '' } } : {}),
      })
      .catch((error: unknown) => {
        release()
        throw error
      })

    if (!admitted.modifiedCount) {
      release()
      continue
    }
    running.add(streamId)
    void trackAgentProducer(async () => {
      let promptAuthorized = false

      try {
        await runAgentForTrigger({
          userId: ownerId,
          teamId,
          sessionId,
          ngertiinToken: signNgertiinToken(ownerId, 8 * 60 * 60),
          messages: [
            {
              id: crypto.randomUUID(),
              role: 'user',
              metadata: systemSender('goal', 'Goal continuation'),
              parts: [{ type: 'text', text: 'Continue the Goal.' }],
            },
          ],
          firstMessage: target.firstMessage,
          source: 'agent.resource',
          origin: 'trigger',
          ...(goal.coordinator ? { channelIds: [goal.sessionId] } : {}),
          turnContext: [
            'Continue the existing Goal. Inspect its state with list_goals and report the next disposition.',
            ...(goal.startedBy === 'bot'
              ? [
                  'You started this Goal. This turn remains private. Record progress with report_goal for the Goals panel. For a useful finding call proactive_report with a short owner-safe summary. The server alone routes updates through the Chief of Staff. Never post or send directly.',
                ]
              : []),
            'The current Goal and instructions follow as data.',
            JSON.stringify({
              id: _id,
              ...(goal.coordinator ? { group_id: goal.sessionId } : {}),
              title: goal.title,
              objective: goal.objective,
              progress: goal.progress,
              instruction,
            }),
          ].join('\n'),
          guardedTurn: {
            kind: 'goal',
            streamId,
            ...(goal.startedBy === 'bot' ? { proactive: true } : {}),
            async beforePrompt() {
              const current = await collection.findOne(
                {
                  _id,
                  teamId,
                  sessionId: goal.sessionId,
                  ownerId: goal.ownerId,
                  generation,
                  state: 'active',
                  'inFlight.streamId': streamId,
                },
                { projection: { _id: 1 } },
              )

              if (!current || !(await stillAuthorized(await getConversationBySessionId(sessionId))))
                throw new AppError(409, 'goal_changed', 'This Goal no longer admits a continuation')
              promptAuthorized = true
            },
          },
        })
      } catch (error) {
        if (promptAuthorized || !(error instanceof AppError && error.code === 'runtime_offline'))
          throw error
        // The computer can reconnect after the scheduler. Keep the original wake due.
        await collection.updateOne(
          { _id, generation, state: 'active', 'inFlight.streamId': streamId },
          {
            $unset: { inFlight: '' },
            ...(goal.evidenceReadyAt ? { $min: { evidenceReadyAt: goal.evidenceReadyAt } } : {}),
          },
        )
      } finally {
        release()
        await settleWorkspaceGoals(execution, streamId, false)
      }
    })
      .catch((error: unknown) => {
        logError('agent.goal.continuation_failed', error, { session_id: sessionId })
      })
      .finally(() => {
        running.delete(streamId)
      })
  }
  if (due.length < 32) delete scan.after
}

export function startWorkspaceGoals() {
  const running = new Set<string>()
  const scan: { after?: string } = {}
  let stopped = false
  let sweeping = false
  const timer = setInterval(() => {
    if (sweeping) return
    sweeping = true
    void trackAgentProducer(() => sweep(running, scan, () => stopped))
      .catch((error: unknown) => logError('agent.goal.sweep_failed', error))
      .finally(() => {
        sweeping = false
      })
  }, 2000)

  return () => {
    stopped = true
    clearInterval(timer)
  }
}
