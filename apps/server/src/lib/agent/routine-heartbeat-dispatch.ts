import { randomUUID } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { getTeamMembership, signNgertiinToken } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { runAgentForTrigger } from '@/routes/agent/trigger-run'
import { proactiveOwners } from './chief-store'
import { buildTriggerRunStamp } from './conversation-trigger-run'
import { systemSender } from './message-metadata'
import { trackAgentProducer } from './producer-drain'
import { currentDay, localClock, nextActiveSlot, proactiveTurnContext } from './proactive'
import { canUseSignal } from './proactive-access'
import { pendingSignals, signalContext } from './proactive-signals'
import { occurrenceId } from './proactive-store'
import { heartbeatWindow, reconcileLostHeartbeat, settleRoutine } from './routine-heartbeat'
import { agentTriggers } from './trigger-db'
import { resolveMessageTemplate } from './trigger-executor-context'
import { TRIGGER_SENDER_PREFIX } from './trigger-missed-runs'
import type { AgentTrigger } from './trigger-db'

import { claimHeartbeat } from './routine-heartbeat-claim'

const DEFER_RETRY_MS = 60_000

export async function admitHeartbeat(
  trigger: AgentTrigger,
  running: Set<string>,
  stopped: () => boolean,
) {
  const claim = await claimHeartbeat(trigger)

  if (!claim) return
  const {
    teamId,
    ownerId,
    targetSessionId,
    groupRoutineExecutor,
    _id,
    heartbeatNextAt,
    loop,
    intervalSeconds,
    revision,
    proactive,
    owner,
    timeZone,
    canDispatch,
    task,
    sessionId,
    scope,
    hasHigherPriorityWork,
    release,
  } = claim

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
