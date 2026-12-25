import { useState } from 'react'

import { useProactiveSettings } from '../../../api/proactive'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { request } from '../../../workspace-request'
import { toast } from '../../ui/toast'

import { useRoutineList } from './useRoutineList'

import type { AgentTrigger } from '../../../api/agent-trigger-types'
import type { SubmitEvent } from 'react'

export function useSummaryRoutines({
  teamId,
  sessionId,
  runtimeId,
  currentChatId = sessionId,
  onOpenSession,
  canCreateHeartbeat,
  groupRoutineBots,
  isPersonalLocalComputer,
  active = true,
}: {
  teamId: string
  sessionId: string
  runtimeId?: string
  currentChatId?: string
  onOpenSession?: (id: string) => void
  canCreateHeartbeat?: boolean
  groupRoutineBots?: { sessionId: string; title: string }[]
  /** True when the target session is bound to a personal laptop (`This computer` / `Other computer`). */
  isPersonalLocalComputer?: boolean
  active?: boolean
}) {
  const { data: owner } = useProactiveSettings(teamId)
  const waitingForSetup = Boolean(useCurrentUser()?.cloudEnabled && !runtimeId)
  const { triggers, loaded, error, pending, add, update, markNotUrgent, checkNow, canRetry } =
    useRoutineList(teamId, sessionId, active)
  const [creating, setCreating] = useState<'heartbeat' | 'loop' | null>(null)
  const [selfPaced, setSelfPaced] = useState(false)
  const [saving, setSaving] = useState(false)

  async function saveRoutine(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !creating) return
    const fields = new FormData(event.currentTarget, event.nativeEvent.submitter)

    setSaving(true)
    try {
      const created = await request<AgentTrigger>('/agent/triggers', 'POST', {
        teamId,
        targetSessionId: sessionId,
        triggerType: creating,
        enabled: !fields.has('paused'),
        name: fields.get('name'),
        messageTemplate: fields.get('instructions'),
        ...(groupRoutineBots ? { groupRoutineExecutor: fields.get('executor') } : {}),
        ...(creating === 'heartbeat'
          ? { heartbeatIntervalSeconds: Number(fields.get('interval')) * 60 }
          : {
              loopSchedule: {
                intervalSeconds: Number(fields.get('interval')),
                ...(selfPaced
                  ? {
                      selfPaced: fields.get('maxInterval')
                        ? { maxIntervalSeconds: Number(fields.get('maxInterval')) }
                        : {},
                    }
                  : {}),
                ...(fields.get('maxRuns') ? { maxRuns: Number(fields.get('maxRuns')) } : {}),
                ...(fields.get('artifactName') || fields.get('exactText')
                  ? {
                      until: {
                        artifactName: fields.get('artifactName'),
                        exactText: fields.get('exactText'),
                      },
                    }
                  : {}),
              },
            }),
      })

      await add(created)
      setCreating(null)
    } catch (err) {
      toast.apiError(t('Could not create the Routine'), err)
    } finally {
      setSaving(false)
    }
  }

  const executorOptions = (
    <>
      <option value="auto">{t('Automatic')}</option>
      {groupRoutineBots?.map((bot) => (
        <option key={bot.sessionId} value={bot.sessionId}>
          {bot.title}
        </option>
      ))}
    </>
  )

  return {
    teamId,
    runtimeId,
    currentChatId,
    onOpenSession,
    canCreateHeartbeat,
    groupRoutineBots,
    isPersonalLocalComputer,
    owner,
    waitingForSetup,
    triggers,
    loaded,
    error,
    pending,
    update,
    markNotUrgent,
    checkNow,
    canRetry,
    creating,
    setCreating,
    selfPaced,
    setSelfPaced,
    saving,
    saveRoutine,
    executorOptions,
  }
}

export type SummaryRoutinesModel = ReturnType<typeof useSummaryRoutines>
