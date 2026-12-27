import { useQuery } from '@tanstack/react-query'
import { Repeat, Target } from 'lucide-react'

import { api } from '../../api'
import { t } from '../../i18n'
import { request, withQuery } from '../../workspace-request'

import { Ghost, Loading, POLL_MS, Quiet, Tray, TrayRow } from './parts'
import { PIXEL_ART } from './pixelArt'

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
  if (goal.workState === 'completion_pending') return { text: t('Verifying'), tone: 'text-tertiary' }

  return { text: t('Active'), tone: 'text-primary' }
}

export function GoalsPanel({ teamId, onOpenConversation }: Omit<HomeProps, 'onOpenLink'>) {
  const { data, isError } = useQuery({
    queryKey: ['home-goals', teamId],
    queryFn: () => request<{ goals: Goal[] }>(withQuery('/agent/goals', { teamId })),
    refetchOnMount: 'always',
    refetchInterval: POLL_MS,
  })
  const goals = data?.goals.filter((goal) => goal.state !== 'stopped').slice(0, 5)

  return (
    <Tray title={t('Goals')} icon={Target}>
      {!goals && !isError ? (
        <Loading />
      ) : !goals ? (
        <Quiet>{t('Could not load Goals')}</Quiet>
      ) : goals.length === 0 ? (
        <Ghost art={PIXEL_ART.goals} note={t('No Goals yet')}>
          <GoalRows goals={sampleGoals()} />
        </Ghost>
      ) : (
        <GoalRows goals={goals} onOpen={onOpenConversation} />
      )}
    </Tray>
  )
}

function routineWhen(trigger: AgentTrigger): string {
  if (trigger.triggerType === 'webhook') return t('Webhook')
  if (!trigger.nextRunAt) return trigger.scheduleDescription ?? ''
  const at = new Date(trigger.nextRunAt)
  const today = at.toDateString() === new Date().toDateString()

  return at.toLocaleString(undefined, today ? { timeStyle: 'short' } : { weekday: 'short', hour: '2-digit', minute: '2-digit' })
}

export function RoutinePanel({ teamId, onOpenConversation }: Omit<HomeProps, 'onOpenLink'>) {
  const { data, isError } = useQuery({
    queryKey: ['home-routines', teamId],
    queryFn: () => api.agentListTriggers(teamId),
    refetchOnMount: 'always',
    refetchInterval: POLL_MS,
  })
  // Soonest first; webhooks, which run on demand, after the scheduled ones.
  const routines = data
    ?.filter((trigger) => trigger.enabled)
    .sort((a, b) => (a.nextRunAt ?? '~').localeCompare(b.nextRunAt ?? '~'))
    .slice(0, 5)

  return (
    <Tray title={t('Routine')} icon={Repeat}>
      {!routines && !isError ? (
        <Loading />
      ) : !routines ? (
        <Quiet>{t('Could not load Routines')}</Quiet>
      ) : routines.length === 0 ? (
        <Ghost art={PIXEL_ART.routines} note={t('No Routines yet')}>
          <RoutineRows routines={sampleRoutines()} />
        </Ghost>
      ) : (
        <RoutineRows routines={routines} onOpen={onOpenConversation} />
      )}
    </Tray>
  )
}

const NOW = new Date().toISOString()

/** Sample rows behind an empty Goals panel. */
const sampleGoals = (): Goal[] => [
  { id: 's1', title: t('Keep weekly dependency upgrades green'), progress: '3 of 4', state: 'active', workState: 'ready', sessionId: '' },
  { id: 's2', title: t('Triage every alert within an hour'), progress: '', state: 'completed', workState: 'ready', sessionId: '' },
]

/** Sample rows behind an empty Routine panel. */
const sampleRoutines = (): AgentTrigger[] =>
  [t('Service health summary'), t('Draft release notes')].map((name, i) => ({
    id: `s${String(i)}`,
    userId: '',
    name,
    triggerType: 'cron',
    scheduleDescription: i ? t('Fridays at 17:00') : t('Weekdays at 09:00'),
    messageTemplate: '',
    enabled: true,
    createdAt: NOW,
    updatedAt: NOW,
  }))

/** Without `onOpen` the rows only show, as behind an empty panel. */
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

function RoutineRows({ routines, onOpen }: { routines: AgentTrigger[]; onOpen?: (sessionId: string) => void }) {
  return (
    <>
      {routines.map((trigger) => {
        const target = trigger.targetSessionId

        return (
          <TrayRow key={trigger.id} onClick={target && onOpen ? () => onOpen(target) : undefined}>
            <span className="truncate text-[13.5px] text-primary">{trigger.name}</span>
            <span className="truncate text-[12px] text-tertiary">
              {routineWhen(trigger)}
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
