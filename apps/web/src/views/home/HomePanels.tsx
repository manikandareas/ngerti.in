import { useQuery } from '@tanstack/react-query'
import { Repeat, Target } from 'lucide-react'

import { api } from '../../api'
import {
  routineTime,
  routineLabel,
  routineName,
} from '../../components/agent/summary/triggerLabels'
import { t } from '../../i18n'
import { request, withQuery } from '../../workspace-request'

import { Loading, POLL_MS, Quiet, Tray, TrayRow } from './parts'

import type { HomeProps } from './parts'
import type { AgentTrigger } from '../../api/agent-trigger-types'

/** A Goal as `/agent/goals` lists it. */
type Goal = {
  id: string
  title: string
  progress: string
  state: 'active' | 'paused' | 'stopped' | 'completed'
  workState: 'ready' | 'waiting' | 'blocked' | 'completion_pending'
  sessionId: string
}

// ─── Goals and Routine ─────────────────────────────────────────────────────

function goalLabel(goal: Goal): { text: string; tone: string } {
  if (goal.state === 'completed') return { text: t('Completed'), tone: 'text-status-success' }
  if (goal.state === 'paused') return { text: t('Paused'), tone: 'text-tertiary' }
  if (goal.state === 'stopped') return { text: t('Stopped'), tone: 'text-tertiary' }
  if (goal.workState === 'blocked') return { text: t('Blocked'), tone: 'text-status-attention' }
  if (goal.workState === 'waiting') return { text: t('Waiting'), tone: 'text-tertiary' }
  if (goal.workState === 'completion_pending')
    return { text: t('Verifying'), tone: 'text-tertiary' }

  return { text: t('Active'), tone: 'text-primary' }
}

export function GoalsPanel({ teamId, onOpenConversation }: Omit<HomeProps, 'onOpenLink'>) {
  const { data, isError } = useQuery({
    queryKey: ['home-goals', teamId],
    queryFn: () => request<{ goals: Goal[] }>(withQuery('/agent/goals', { teamId })),
    refetchInterval: POLL_MS,
  })
  const goals = data?.goals.filter((goal) => goal.state !== 'stopped').slice(0, 5)

  if (!isError && !goals?.length) return null

  return (
    <Tray title={t('Goals')} icon={Target}>
      {!goals && !isError ? (
        <Loading />
      ) : !goals ? (
        <Quiet>{t('Could not load Goals')}</Quiet>
      ) : (
        <GoalRows goals={goals} onOpen={onOpenConversation} />
      )}
    </Tray>
  )
}

export function RoutinePanel({ teamId, onOpenConversation }: Omit<HomeProps, 'onOpenLink'>) {
  const { data, isError } = useQuery({
    queryKey: ['home-routines', teamId],
    queryFn: () => api.agentListTriggers(teamId),
    refetchInterval: POLL_MS,
  })
  // Soonest first; webhooks, which run on demand, after the scheduled ones.
  const routines = data
    ?.filter(
      (trigger) => trigger.enabled && (!trigger.proactive || trigger.heartbeatOutcome === 'failed'),
    )
    .sort((a, b) => (a.nextRunAt ?? '~').localeCompare(b.nextRunAt ?? '~'))
    .slice(0, 5)

  if (!isError && !routines?.length) return null

  return (
    <Tray title={t('Upcoming routines')} icon={Repeat}>
      {!routines && !isError ? (
        <Loading />
      ) : !routines ? (
        <Quiet>{t('Could not load Routines')}</Quiet>
      ) : (
        <RoutineRows routines={routines} onOpen={onOpenConversation} />
      )}
    </Tray>
  )
}

function GoalRows({ goals, onOpen }: { goals: Goal[]; onOpen?: (sessionId: string) => void }) {
  return (
    <>
      {goals.map((goal) => {
        const label = goalLabel(goal)

        return (
          <TrayRow key={goal.id} onClick={onOpen && (() => onOpen(goal.sessionId))}>
            <span className="truncate text-[13.5px] text-primary">{goal.title}</span>
            <span className="truncate text-[12px] text-tertiary">
              <span className={label.tone}>{label.text}</span>
              {goal.progress && ` · ${goal.progress}`}
            </span>
          </TrayRow>
        )
      })}
    </>
  )
}

function RoutineRows({
  routines,
  onOpen,
}: {
  routines: AgentTrigger[]
  onOpen?: (sessionId: string) => void
}) {
  return (
    <>
      {routines.map((trigger) => {
        const target = trigger.targetSessionId

        return (
          <TrayRow key={trigger.id} onClick={target && onOpen ? () => onOpen(target) : undefined}>
            <span className="truncate text-[13.5px] text-primary">{routineName(trigger)}</span>
            <span className="truncate text-[12px] text-tertiary">
              {trigger.nextRunAt ? routineTime(trigger, trigger.nextRunAt) : routineLabel(trigger)}
              {trigger.lastRunAt && trigger.heartbeatOutcome === 'failed' && (
                <span className="text-status-attention"> · {t('Last run failed')}</span>
              )}
            </span>
          </TrayRow>
        )
      })}
    </>
  )
}
