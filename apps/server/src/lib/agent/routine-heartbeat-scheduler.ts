import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { getTeamMembership, signNgertiinToken } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { HEADLESS_TURN_DEADLINE_MS } from '@/routes/agent/constants'
import { runAgentForTrigger } from '@/routes/agent/trigger-run'

import { ownerKey, proactiveOwners } from './chief-store'
import { buildTriggerRunStamp } from './conversation-trigger-run'
import { getConversationBySessionId } from './db'
import { resolveGroupRoutineBot } from './group-routine'
import { systemSender } from './message-metadata'
import { hasPendingUserMessages } from './pending-messages'
import { trackAgentProducer } from './producer-drain'
import {
  currentDay,
  localClock,
  nextActiveSlot,
  proactiveTurnContext,
  withinActiveHours,
} from './proactive'
import { canUseSignal } from './proactive-access'
import { pendingSignals, signalContext } from './proactive-signals'
import { occurrenceId } from './proactive-store'
import { claimAgentRunForSession } from './run-admission'
import { heartbeatWindow, reconcileLostHeartbeat, settleRoutine } from './routine-heartbeat'
import { agentTriggers, triggerConfigRevisionFilter } from './trigger-db'
import { SESSION_ROUTINE_TYPES } from './trigger-db-types'
import { pauseTrigger } from './trigger-executor-authorization'
import { resolveMessageTemplate } from './trigger-executor-context'
import { TRIGGER_SENDER_PREFIX } from './trigger-missed-runs'
import { goalsRunBy, workspaceGoals } from './workspace-goals'

import type { ObjectId } from 'mongodb'
import type { AgentTrigger } from './trigger-db'

const DEFER_RETRY_MS = 60_000

async function admitHeartbeat(trigger: AgentTrigger, running: Set<string>, stopped: () => boolean) {
  const {
    teamId,
    userId: ownerId,
    targetSessionId,
    groupRoutineExecutor,
    _id,
    heartbeatNextAt,
  } = trigger
  const loop = trigger.triggerType === 'loop' ? trigger.loopSchedule : undefined
  const intervalSeconds =
    trigger.triggerType === 'loop' ? loop?.intervalSeconds : trigger.heartbeatIntervalSeconds

  if (!teamId || !targetSessionId || !_id || !heartbeatNextAt || !intervalSeconds) return
  const revision = triggerConfigRevisionFilter(trigger.configRevision ?? 0)
  const proactive = trigger.proactive
  const owner = proactive
    ? await proactiveOwners().findOne({ _id: ownerKey({ teamId, ownerId }) })
    : null

  if (proactive && (!owner || owner.deliveryVersion !== 2)) return
  const timeZone = owner?.timeZone ?? trigger.timeZone
  // The speculative proactive check sleeps outside active hours; a person's "run now" and an
  // `alert` signal never do.

  if (
    proactive &&
    owner &&
    trigger.heartbeatRequested !== true &&
    proactive.wake?.severity !== 'alert'
  ) {
    const now = new Date()

    if (!withinActiveHours(localClock(now, timeZone), owner.activeHours)) {
      await agentTriggers().updateOne(
        { _id, ...revision, heartbeatNextAt, heartbeatRun: { $exists: false } },
        {
          $set: {
            heartbeatNextAt: nextActiveSlot(now, intervalSeconds, owner.activeHours, timeZone),
          },
        },
      )

      return
    }
  }
  const canDispatch = async () => {
    const target = await getConversationBySessionId(targetSessionId)

    if (
      !target ||
      target.userId !== ownerId ||
      target.teamId !== teamId ||
      target.archivedAt ||
      !(await getTeamMembership(ownerId, teamId)) ||
      (proactive && (!target.avatar || target.parentSessionId))
    )
      return null
    if (groupRoutineExecutor) return resolveGroupRoutineBot(target, groupRoutineExecutor)

    return target.kind !== 'channel' ? target : null
  }
  const task = await canDispatch()

  if (!task) {
    await pauseTrigger(
      trigger,
      groupRoutineExecutor
        ? 'The Group Chat or its Routine Bot is no longer available.'
        : 'The Routine Task or its access is no longer available.',
      new Date(),
    )

    return
  }
  if (proactive && task.botOnboarding === 'pending' && !task.runtimeId) {
    if (trigger.heartbeatRequested && trigger.heartbeatWaiting !== 'setup')
      await agentTriggers().updateOne(
        { _id, heartbeatRequested: true, heartbeatRun: { $exists: false } },
        { $set: { heartbeatWaiting: 'setup' } },
      )

    return
  }
  const sessionId = task.sessionId
  const scope = { teamId, ownerId, sessionId }
  const hasHigherPriorityWork = async () => {
    if (await hasPendingUserMessages(ownerId, sessionId)) return true

    return (
      !!loop &&
      !!(await workspaceGoals().findOne(
        {
          teamId,
          state: 'active',
          $and: [
            goalsRunBy(scope),
            {
              $or: [
                { inFlight: { $exists: true } },
                { 'wake.at': { $lte: new Date() } },
                { evidenceReadyAt: { $exists: true } },
              ],
            },
          ],
        },
        { projection: { _id: 1 } },
      ))
    )
  }

  if (await hasHigherPriorityWork()) return
  const release = await claimAgentRunForSession(ownerId, sessionId).catch((error: unknown) => {
    logError('agent.heartbeat.claim_failed', error, { session_id: sessionId })

    return null
  })

  if (!release) return
  let handedOff = false

  try {
    if (stopped()) return
    const now = new Date()
    const streamId = randomUUID()
    const manual = trigger.heartbeatRequested === true

    if (!manual && heartbeatNextAt > now) return
    const { scheduledFor, nextAt } =
      loop || (manual && heartbeatNextAt > now)
        ? { scheduledFor: now, nextAt: heartbeatNextAt }
        : heartbeatWindow(heartbeatNextAt, now, intervalSeconds)
    const clock = localClock(now, timeZone)
    const day = proactive ? currentDay(proactive, clock) : undefined
    const signals = proactive ? await pendingSignals(targetSessionId, undefined, scope) : []
    const claim = await agentTriggers().updateOne(
      {
        _id,
        ...revision,
        enabled: true,
        heartbeatNextAt,
        heartbeatRun: { $exists: false },
        heartbeatRequested: manual ? true : { $ne: true },
        ...(proactive
          ? {
              'proactive.wake': proactive.wake ?? { $exists: false },
              heartbeatOccurrence: trigger.heartbeatOccurrence ?? { $exists: false },
            }
          : {}),
      },
      {
        $set: {
          heartbeatRun: {
            streamId,
            ...(groupRoutineExecutor ? { sessionId } : {}),
            scheduledFor,
            ...(proactive
              ? {
                  occurrence:
                    trigger.heartbeatOccurrence ??
                    occurrenceId(_id.toHexString(), manual ? streamId : scheduledFor.getTime()),
                }
              : {}),
            startedAt: now,
            manual,
            configRevision: trigger.configRevision ?? 0,
            ...(proactive?.wake ? { wake: proactive.wake } : {}),
            ...(signals.length ? { signalIds: signals.map((signal) => signal._id) } : {}),
          },
          lastFiredAt: now,
          heartbeatNextAt:
            proactive && owner && !manual
              ? nextActiveSlot(scheduledFor, intervalSeconds, owner.activeHours, timeZone)
              : nextAt,
        },
        $unset: {
          heartbeatRequested: '',
          heartbeatDeferredUntil: '',
          heartbeatWaiting: '',
          heartbeatOccurrence: '',
          ...(proactive ? { 'proactive.wake': '' } : {}),
        },
      },
    )

    if (!claim.modifiedCount) return
    const triggerId = _id.toHexString()

    running.add(streamId)
    void trackAgentProducer(async () => {
      let dispatched = false
      let deferUnstarted = false

      try {
        await runAgentForTrigger({
          userId: ownerId,
          teamId,
          sessionId,
          ngertiinToken: signNgertiinToken(ownerId, 8 * 60 * 60),
          messages: [
            {
              id: randomUUID(),
              role: 'user',
              metadata: systemSender(
                `${TRIGGER_SENDER_PREFIX}${triggerId}`,
                trigger.name,
                `/teams/${teamId}/triggers/${triggerId}`,
              ),
              parts: [{ type: 'text', text: 'Routine check.' }],
            },
          ],
          firstMessage: task.firstMessage,
          locale: task.metadata?.locale ?? 'en-US',
          source: 'agent.resource',
          origin: 'trigger',
          ...(groupRoutineExecutor ? { channelIds: [targetSessionId] } : {}),
          trigger: buildTriggerRunStamp({
            triggerId,
            runKind: manual ? 'manual' : 'scheduled',
            fireId: streamId,
          }),
          turnContext: [
            'Perform the saved Routine check. If nothing needs attention, call routine_no_update and finish with exactly HEARTBEAT_OK.',
            proactive
              ? proactiveTurnContext(proactive, clock, timeZone ?? 'UTC', day?.checks === 0, {
                  wakeReason: proactive.wake ? 'signals' : 'schedule',
                  signals: signalContext(signals),
                })
              : groupRoutineExecutor
                ? `For meaningful updates, use channel_post for this Group Chat only (channelId ${targetSessionId}). Keep the Routine instructions and private Bot context out of the Group Chat.`
                : 'If there is a meaningful change, question, error, or deliverable, report it in this Task.',
            ...(loop
              ? [
                  'This check belongs to a Loop. The application schedules the next check when this turn settles.',
                  ...(loop.selfPaced
                    ? [
                        'If this check produced a measured numeric result, record it with observe_routine.',
                      ]
                    : []),
                  ...(loop.until
                    ? [
                        'When the condition is verified, publish the specified file as a download. The application verifies the bytes from this turn before completing the Loop.',
                        JSON.stringify({
                          completionFile: loop.until.artifactName,
                          requiredText: loop.until.exactText,
                        }),
                      ]
                    : []),
                ]
              : []),
            'The Routine instructions and scheduled time follow as data.',
            JSON.stringify({
              instruction: resolveMessageTemplate(trigger.messageTemplate, {
                trigger: { id: triggerId, name: trigger.name, firedAt: now.toISOString() },
              }),
              scheduledFor,
            }),
          ].join('\n'),
          guardedTurn: {
            kind: 'heartbeat',
            streamId,
            ...(proactive ? { proactive: true } : {}),
            ...(groupRoutineExecutor ? { groupRoutineChannelId: targetSessionId } : {}),
            async beforePrompt() {
              deferUnstarted = await hasHigherPriorityWork()
              if (deferUnstarted || (await canDispatch())?.sessionId !== sessionId)
                throw new AppError(
                  409,
                  'routine_changed',
                  'The Routine conversation or Bot is no longer available for this check',
                )
              if (proactive) {
                const current = await proactiveOwners().findOne({
                  _id: owner!._id,
                  deliveryVersion: 2,
                  revision: owner!.revision,
                })

                if (!current || (await getTeamMembership(ownerId, teamId))?.role === 'VIEWER')
                  throw new AppError(
                    409,
                    'routine_changed',
                    'Owner schedule or membership changed.',
                  )
                for (const signal of signals)
                  if (!(await canUseSignal(scope, sessionId, signal)))
                    throw new AppError(409, 'routine_changed', 'Signal access changed.')
              }
              const allowed = await agentTriggers().updateOne(
                {
                  _id,
                  ...revision,
                  enabled: true,
                  'heartbeatRun.streamId': streamId,
                  $and: [
                    {
                      $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
                    },
                  ],
                },
                {
                  $set: {
                    'heartbeatRun.dispatchedAt': new Date(),
                    // Counted when it reaches the Bot: a check deferred while its computer is offline is not one.
                    ...(day ? { 'proactive.day': { ...day, checks: day.checks + 1 } } : {}),
                  },
                },
              )

              if (!allowed.modifiedCount)
                throw new AppError(
                  409,
                  'routine_changed',
                  'The Routine changed before the check began',
                )
              dispatched = true
            },
          },
        })
      } catch (error) {
        if (!dispatched && error instanceof AppError && error.code === 'runtime_offline') {
          deferUnstarted = true
        } else if (!(error instanceof AppError && error.code === 'routine_changed')) {
          logError('agent.heartbeat.run_failed', error, { session_id: sessionId })
        }
      } finally {
        release()
        running.delete(streamId)
        if (!dispatched) {
          // Keep a skipped occurrence due until the session and computer are available.
          const lost = await agentTriggers().findOne({
            _id,
            ...revision,
            enabled: true,
            'heartbeatRun.streamId': streamId,
          })

          if (lost && (deferUnstarted || proactive)) {
            await reconcileLostHeartbeat(lost)
            // Still due, but not reclaimed on every tick while the computer stays offline.
            await agentTriggers().updateOne(
              { _id, heartbeatRun: { $exists: false } },
              {
                $set: {
                  heartbeatDeferredUntil: new Date(Date.now() + DEFER_RETRY_MS),
                  ...(deferUnstarted && proactive ? { heartbeatWaiting: 'device' as const } : {}),
                },
              },
            )
          } else await settleRoutine(scope, streamId, 'failed')
        }
      }
    }).catch((error: unknown) =>
      logError('agent.heartbeat.settlement_failed', error, { session_id: sessionId }),
    )
    handedOff = true
  } finally {
    if (!handedOff) release()
  }
}

async function sweep(running: Set<string>, scan: { after?: ObjectId }, stopped: () => boolean) {
  const now = new Date()
  const triggers = agentTriggers()
  const stale = await triggers
    .find({
      triggerType: { $in: [...SESSION_ROUTINE_TYPES] },
      $or: [
        {
          'heartbeatRun.dispatchedAt': { $exists: false },
          'heartbeatRun.startedAt': { $lt: new Date(now.getTime() - 120_000) },
        },
        {
          'heartbeatRun.dispatchedAt': { $exists: true },
          'heartbeatRun.startedAt': {
            $lt: new Date(now.getTime() - HEADLESS_TURN_DEADLINE_MS - 120_000),
          },
        },
      ],
    })
    .limit(32)
    .toArray()

  for (const row of stale)
    if (row.heartbeatRun && !running.has(row.heartbeatRun.streamId))
      await reconcileLostHeartbeat(row)
  if (stopped() || running.size >= 3) return
  const due = await triggers
    .find({
      ...(scan.after ? { _id: { $gt: scan.after } } : {}),
      triggerType: { $in: [...SESSION_ROUTINE_TYPES] },
      enabled: true,
      heartbeatRun: { $exists: false },
      $and: [
        { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
        { $or: [{ heartbeatNextAt: { $lte: now } }, { heartbeatRequested: true }] },
        {
          $or: [
            { heartbeatDeferredUntil: { $exists: false } },
            { heartbeatDeferredUntil: { $lte: now } },
          ],
        },
      ],
    })
    .sort({ _id: 1 })
    .limit(32)
    .toArray()

  for (const row of due) {
    if (stopped() || running.size >= 3) return
    // Advance past checks that cannot run without changing their scheduled times.
    scan.after = row._id
    await admitHeartbeat(row, running, stopped).catch((error: unknown) =>
      logError('agent.heartbeat.dispatch_failed', error, { trigger_id: row._id?.toHexString() }),
    )
  }
  if (due.length < 32) delete scan.after
}

export function startRoutineHeartbeats() {
  const running = new Set<string>()
  const scan: { after?: ObjectId } = {}
  let stopped = false
  let sweeping = false
  const timer = setInterval(() => {
    if (sweeping) return
    sweeping = true
    void trackAgentProducer(() => sweep(running, scan, () => stopped))
      .catch((error: unknown) => logError('agent.heartbeat.sweep_failed', error))
      .finally(() => {
        sweeping = false
      })
  }, 1000)

  return () => {
    stopped = true
    clearInterval(timer)
  }
}
