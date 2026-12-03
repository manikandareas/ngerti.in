import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { t } from '../../../i18n'
import { usesWorkspaceClient } from '../../../workspace-client'
import { request, withQuery } from '../../../workspace-request'
import { usePushed } from '../../channels/agentChanges'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'

import { SummarySection } from './ChatSummaryRows'

type GoalState = 'active' | 'paused' | 'stopped' | 'completed'
type Goal = {
  id: string
  title: string
  objective: string
  progress: string
  state: GoalState
  workState: 'ready' | 'waiting' | 'blocked' | 'completion_pending'
  nextRunAt: string | null
  revision: number
  coordinatorId?: string
}

type Coordinator = { sessionId: string; title: string }

function stateLabel(goal: Goal) {
  if (goal.state === 'paused') return t('Paused')
  if (goal.state === 'stopped') return t('Stopped')
  if (goal.state === 'completed') return t('Completed')
  if (goal.workState === 'waiting') return t('Waiting')
  if (goal.workState === 'blocked') return t('Blocked')
  if (goal.workState === 'completion_pending') return t('Verifying')
  return t('Active')
}

export function ChatSummaryGoals({
  teamId,
  sessionId,
  groupAgents,
}: {
  teamId: string
  sessionId: string
  groupAgents?: Coordinator[]
}) {
  const path = `/agent/conversations/${encodeURIComponent(sessionId)}/goals`
  const connected = usePushed(teamId)
  const [busy, setBusy] = useState(false)
  const { data, isError, refetch } = useQuery({
    queryKey: ['workspace-goals', teamId, sessionId],
    queryFn: () => request<{ goals: Goal[]; canManage: boolean }>(withQuery(path, { teamId })),
    enabled: usesWorkspaceClient,
    refetchInterval: (query) =>
      !connected ||
      groupAgents ||
      query.state.data?.goals.some(({ state }) => state === 'active' || state === 'paused')
        ? 5_000
        : false,
  })

  useEffect(() => {
    if (!usesWorkspaceClient) return

    return window.api.onAgentChanges((change) => {
      if (
        !change.projectRegistry &&
        change.teamId === teamId &&
        (change.sessionId === sessionId || change.sessionId === null)
      )
        void refetch()
    })
  }, [refetch, sessionId, teamId])

  async function change(
    goal: Goal,
    update: { state: 'active' | 'paused' | 'stopped' } | { coordinator_id: string },
  ) {
    setBusy(true)
    try {
      const endpoint = `${path}/${encodeURIComponent(goal.id)}${'coordinator_id' in update ? '/coordinator' : ''}`
      await request(withQuery(endpoint, { teamId }), 'PATCH', {
        ...update,
        expected_revision: goal.revision,
      })
      await refetch()
    } catch (error) {
      toast.apiError(t('Could not update the Goal'), error)
    } finally {
      setBusy(false)
    }
  }

  if (isError || !data?.goals.length) {
    if (!groupAgents) return null
    return (
      <SummarySection title={t('Goals')}>
        <p className="px-1 text-xs text-tertiary">
          {isError ? t('Could not load Goals') : data ? t('No Goals yet') : t('Loading…')}
        </p>
      </SummarySection>
    )
  }

  return (
    <SummarySection title={t('Goals')}>
      {data.goals.map((goal) => (
        <div key={goal.id} className="min-w-0 space-y-1 rounded-md py-2">
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0 break-words text-[13px] font-medium text-main">
              {goal.title}
            </span>
            <span className="shrink-0 text-xs text-tertiary">{stateLabel(goal)}</span>
          </div>
          <p className="break-words text-xs text-secondary">{goal.progress || goal.objective}</p>
          {goal.coordinatorId && groupAgents && (
            <label className="flex items-center gap-2 text-xs text-tertiary">
              {t('Coordinator')}
              {data.canManage && (goal.state === 'active' || goal.state === 'paused') ? (
                <select
                  value={goal.coordinatorId}
                  disabled={busy}
                  onChange={(event) => void change(goal, { coordinator_id: event.target.value })}
                  className="min-w-0 rounded-md border border-line-control bg-surface px-2 py-1 text-main"
                >
                  {!groupAgents.some(({ sessionId }) => sessionId === goal.coordinatorId) && (
                    <option value={goal.coordinatorId} disabled>
                      {t('Bot unavailable')}
                    </option>
                  )}
                  {groupAgents.map((bot) => (
                    <option key={bot.sessionId} value={bot.sessionId}>
                      {bot.title}
                    </option>
                  ))}
                </select>
              ) : (
                <span>
                  {groupAgents.find(({ sessionId }) => sessionId === goal.coordinatorId)?.title ??
                    t('Bot unavailable')}
                </span>
              )}
            </label>
          )}
          {goal.state === 'active' && goal.nextRunAt && (
            <time dateTime={goal.nextRunAt} className="block text-xs text-tertiary">
              {t('Next run')} {new Date(goal.nextRunAt).toLocaleString()}
            </time>
          )}
          {data.canManage && (goal.state === 'active' || goal.state === 'paused') && (
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void change(goal, { state: goal.state === 'active' ? 'paused' : 'active' })
                }
              >
                {goal.state === 'active' ? t('Pause') : t('Resume')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void change(goal, { state: 'stopped' })}
              >
                {t('Stop')}
              </Button>
            </div>
          )}
        </div>
      ))}
    </SummarySection>
  )
}
