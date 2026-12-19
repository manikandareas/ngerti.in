import { useQuery } from '@tanstack/react-query'
import { Check, CircleAlert, Loader2, Target } from 'lucide-react'
import { useEffect, useState } from 'react'

import { t } from '../../../i18n'
import { usesWorkspaceClient } from '../../../workspace-client'
import { request, withQuery } from '../../../workspace-request'
import { usePushed } from '../../channels/agentChanges'
import { fromNow } from '../../secondary-sidebar/rowLabels'
import { Row, Chevron, Empty } from '../../secondary-sidebar/rows'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'

import { BotSection } from './BotSection'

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
  startedBy?: 'bot'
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
  bot,
  active = true,
}: {
  teamId: string
  sessionId: string
  bot?: boolean
  groupAgents?: Coordinator[]
  active?: boolean
}) {
  const path = `/agent/conversations/${encodeURIComponent(sessionId)}/goals`
  const connected = usePushed(teamId)
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const { data, isError, refetch } = useQuery({
    queryKey: ['workspace-goals', teamId, sessionId],
    queryFn: () => request<{ goals: Goal[]; canManage: boolean }>(withQuery(path, { teamId })),
    enabled: usesWorkspaceClient && active,
    refetchInterval: (query) =>
      active &&
      (!connected ||
        groupAgents ||
        query.state.data?.goals.some(({ state }) => state === 'active' || state === 'paused'))
        ? 5_000
        : false,
  })

  useEffect(() => {
    if (!usesWorkspaceClient || !active) return

    return window.api.onAgentChanges((change) => {
      if (
        !change.projectRegistry &&
        change.teamId === teamId &&
        (change.sessionId === sessionId || change.sessionId === null)
      )
        void refetch()
    })
  }, [active, refetch, sessionId, teamId])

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

  const disclosure = bot
    ? {
        icon: 'Goals' as const,
        count: data?.goals.length,
        expanded: isError || Boolean(data?.goals.length),
      }
    : undefined

  if (isError || !data?.goals.length) {
    if (!groupAgents && !bot) return null

    return (
      <BotSection title={t('Goals')} disclosure={disclosure}>
        {isError ? (
          <Empty compact icon={<CircleAlert />} title={t('Could not load Goals')}>
            <Button size="sm" variant="ghost" onClick={() => void refetch()}>
              {t('Retry')}
            </Button>
          </Empty>
        ) : data ? (
          <Empty
            compact
            icon={<Target />}
            title={t('No Goals yet')}
            note={t('Ask a Bot here to work toward a goal.')}
          />
        ) : (
          <Empty compact icon={<Loader2 className="animate-spin" />} title={t('Loading…')} />
        )}
      </BotSection>
    )
  }

  return (
    <BotSection title={t('Goals')} disclosure={disclosure}>
      <ul>
        {data.goals.map((goal) => {
          const open = expanded === goal.id
          const match = /^(\d+) of (\d+)$/.exec(goal.progress)
          const done = match ? Number(match[1]) : 0
          const total = match ? Number(match[2]) : 0
          const ratio = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0

          return (
            <Row
              key={goal.id}
              icon={goal.state === 'completed' ? <Check /> : <Target />}
              title={goal.title}
              note={
                goal.state === 'active' && goal.nextRunAt
                  ? `${stateLabel(goal)} · ${t('Next check')} ${fromNow(goal.nextRunAt)}`
                  : stateLabel(goal)
              }
              expanded={open}
              onClick={() => setExpanded(open ? null : goal.id)}
              end={
                total > 0 && goal.state !== 'completed' ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-tertiary">
                    {done}/{total}
                    <svg viewBox="0 0 18 18" className="size-[18px] -rotate-90" aria-hidden>
                      <circle
                        cx="9"
                        cy="9"
                        r="7"
                        fill="none"
                        strokeWidth="2.5"
                        className="stroke-line-control"
                      />
                      <circle
                        cx="9"
                        cy="9"
                        r="7"
                        fill="none"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeDasharray={2 * Math.PI * 7}
                        strokeDashoffset={2 * Math.PI * 7 * (1 - ratio)}
                        className={goal.state === 'active' ? 'stroke-success' : 'stroke-current'}
                      />
                    </svg>
                  </span>
                ) : (
                  <Chevron open={open} />
                )
              }
            >
              {open && (
                <div className="space-y-2 pb-3 pl-[54px] pr-3 text-xs">
                  {goal.startedBy === 'bot' && (
                    <p className="text-[11px] font-medium text-tertiary">{t('Started by Bot')}</p>
                  )}
                  <p className="break-words text-secondary">{goal.objective}</p>
                  {goal.progress && <p className="break-words text-tertiary">{goal.progress}</p>}
                  {goal.coordinatorId && groupAgents && (
                    <label className="flex items-center gap-2 text-xs text-tertiary">
                      {t('Coordinator')}
                      {data.canManage && (goal.state === 'active' || goal.state === 'paused') ? (
                        <select
                          value={goal.coordinatorId}
                          disabled={busy}
                          onChange={(event) =>
                            void change(goal, { coordinator_id: event.target.value })
                          }
                          className="min-w-0 rounded-md border border-line-control bg-surface px-2 py-1 text-main"
                        >
                          {!groupAgents.some(
                            ({ sessionId }) => sessionId === goal.coordinatorId,
                          ) && (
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
                          {groupAgents.find(({ sessionId }) => sessionId === goal.coordinatorId)
                            ?.title ?? t('Bot unavailable')}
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
                          void change(goal, {
                            state: goal.state === 'active' ? 'paused' : 'active',
                          })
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
              )}
            </Row>
          )
        })}
      </ul>
    </BotSection>
  )
}
