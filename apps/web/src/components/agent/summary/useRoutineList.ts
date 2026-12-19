import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { api } from '../../../api'
import { t } from '../../../i18n'
import { queryKeys } from '../../../lib/query/keys'
import { nextOccurrencesAfter } from '../../../views/triggers/calendar/occurrences'
import { request, withQuery } from '../../../workspace-request'
import { toast } from '../../ui/toast'

import type { AgentTrigger, UpdateAgentTriggerInput } from '../../../api/agent-trigger-types'

// Keep the same request across a failed response, including panel close and reopen.
const unconfirmedChecks = new Map<string, { requestId: string; lastRunAt?: string }>()

function nextRunAfterUpdate(row: AgentTrigger, updated: AgentTrigger) {
  if (row.triggerType === 'heartbeat' || row.triggerType === 'loop')
    return updated.nextRunAt ?? null
  if (!updated.enabled || row.triggerType !== 'cron') return null

  return nextOccurrencesAfter(
    row.cronExpression ?? '',
    new Date(),
    1,
    row.timeZone,
  )[0]?.toISOString()
}

export function useRoutineList(teamId: string, sessionId: string, active = true) {
  const client = useQueryClient()
  const queryKey = queryKeys.routineList(teamId, sessionId)
  const { data, isError } = useQuery({
    queryKey,
    queryFn: async () => {
      const rows = await api.agentListTriggers(teamId, sessionId)

      for (const row of rows) {
        const retry = unconfirmedChecks.get(row.id)

        if (
          retry &&
          (row.proactive?.checkState || row.lastRunAt !== retry.lastRunAt || !row.enabled)
        )
          unconfirmedChecks.delete(row.id)
      }

      return rows
    },
    enabled: active,
    retry: false,
    refetchInterval: ({ state }) =>
      !active
        ? false
        : state.data?.some(
              (row) => row.enabled && (row.triggerType === 'heartbeat' || row.triggerType === 'loop'),
            )
          ? 5_000
          : 30_000,
  })
  const updating = useRef(new Set<string>())
  const [pending, setPending] = useState<Set<string>>(new Set())

  async function write(id: string, work: () => Promise<void>, message: string) {
    if (updating.current.has(id)) return
    updating.current.add(id)
    setPending(new Set(updating.current))
    try {
      await work()
    } catch (err) {
      toast.apiError(message, err)
      void client.invalidateQueries({ queryKey })
    } finally {
      updating.current.delete(id)
      setPending(new Set(updating.current))
    }
  }

  async function apply(change: (current: AgentTrigger[]) => AgentTrigger[]) {
    // Discard a read that started before this write, then merge with other rows' edits.
    await client.cancelQueries({ queryKey })
    client.setQueryData<AgentTrigger[]>(queryKey, (rows) => change(rows ?? []))
  }

  const changeRow = (id: string, change: (row: AgentTrigger) => Partial<AgentTrigger>) =>
    apply((rows) => rows.map((row) => (row.id === id ? { ...row, ...change(row) } : row)))

  const add = (created: AgentTrigger) =>
    apply((rows) => [
      { ...created, canManage: true },
      ...rows.filter((row) => row.id !== created.id),
    ])

  function update(trigger: AgentTrigger, patch: UpdateAgentTriggerInput) {
    return write(
      trigger.id,
      async () => {
        const updated = await api.agentUpdateTrigger(trigger.id, patch, teamId)

        if (trigger.proactive)
          void client.invalidateQueries({ queryKey: queryKeys.watches(teamId) })
        await changeRow(trigger.id, (row) => ({
          enabled: updated.enabled,
          groupRoutineExecutor: updated.groupRoutineExecutor,
          proactive: updated.proactive,
          loopProgress: updated.loopProgress,
          loopInProgress: updated.loopInProgress,
          executionAuthorizationError: updated.executionAuthorizationError,
          nextRunAt: nextRunAfterUpdate(row, updated),
        }))
      },
      t('Could not update this Routine'),
    )
  }

  function markNotUrgent(trigger: AgentTrigger, topicKey: string) {
    return write(
      trigger.id,
      async () => {
        const updated = await request<AgentTrigger>(
          withQuery(`/agent/triggers/${trigger.id}/proactive/not-urgent`, { teamId }),
          'POST',
          { topicKey },
        )

        await changeRow(trigger.id, () => ({ proactive: updated.proactive }))
        void client.invalidateQueries({ queryKey: queryKeys.briefings(teamId) })
        toast.success(t('Feedback saved'))
      },
      t('Could not update this Routine'),
    )
  }

  function checkNow(trigger: AgentTrigger) {
    if (trigger.proactive?.checkState) return

    return write(
      trigger.id,
      async () => {
        const attempt = unconfirmedChecks.get(trigger.id) ?? {
          requestId: crypto.randomUUID(),
          lastRunAt: trigger.lastRunAt,
        }

        if (trigger.proactive) unconfirmedChecks.set(trigger.id, attempt)
        await request(
          withQuery(`/agent/triggers/${trigger.id}/test-fire`, { teamId }),
          'POST',
          trigger.proactive ? { requestId: attempt.requestId } : {},
        )
        unconfirmedChecks.delete(trigger.id)
        if (trigger.proactive) {
          await changeRow(trigger.id, (row) => ({
            proactive: { ...row.proactive, checkState: 'queued' },
          }))
          void client.invalidateQueries({ queryKey })
        } else toast.success(t('Routine check queued'))
      },
      t('Could not queue the Routine check'),
    )
  }

  return {
    triggers: data ?? [],
    loaded: Boolean(data),
    error: isError,
    pending,
    add,
    update,
    markNotUrgent,
    checkNow,
    canRetry: (id: string) => unconfirmedChecks.has(id) && !pending.has(id),
  }
}
