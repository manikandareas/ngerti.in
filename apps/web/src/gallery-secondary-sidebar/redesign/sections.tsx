// Redesigned blocks of the Bot sidebar's Agent tab. Each reads and writes the same data the
// production sections do; only how it is shown and handled is new.
import { useQuery } from '@tanstack/react-query'
import { clsx } from 'clsx'
import {
  Check,
  Clock,
  GitBranch,
  Laptop,
  MessageCircleQuestion,
  Plug,
  Repeat,
  ShieldCheck,
  Target,
  Zap,
} from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { request, withQuery } from '../../workspace-request'
import { TEAM } from '../fixtures'

import type { AgentTrigger, ChannelAgent } from '../../api'
import type { CredentialSelectorControl } from '../../components/agent/panel/credentialSections'
import type { SessionInputRequest } from '../../components/agent/summary/sessionInputRequests'
import type { ReactNode } from 'react'

import { chip, fromNow, Row, Section, Chevron, LiveDot, presenceLabel } from '../../components/secondary-sidebar/rows'
export { chip, fromNow, Row, Section, Chevron, LiveDot, presenceLabel }
const underTitle = 'pr-3 pb-2.5 pl-[54px]'

/* ---------- Needs your input ---------- */

export function InputSection({
  requests,
  onOpen,
}: {
  requests: SessionInputRequest[]
  /** Reply in chat: where the question was asked. */
  onOpen: (request: SessionInputRequest) => void
}) {
  // Answered and dismissed here; the gallery has no agent to deliver the answer to.
  const [done, setDone] = useState<Record<string, string>>({})
  const [openId, setOpenId] = useState<string | null>(null)
  const waiting = requests.filter(({ inputRequest }) => !(inputRequest.id in done)).length

  if (!requests.length) return null

  return (
    <Section id="input" title="Needs your input" count={waiting}>
      <ul>
        {requests.map((request) => {
          const ask = request.inputRequest
          const expanded = openId === ask.id

          if (ask.id in done)
            return (
              <Row
                key={ask.id}
                muted
                icon={<Check />}
                title={done[ask.id] || 'Dismissed'}
                note={ask.question}
                end={
                  <button
                    type="button"
                    className="px-1 text-[12px] text-tertiary hover:text-main"
                    onClick={() => setDone(({ [ask.id]: _, ...rest }) => rest)}
                  >
                    Undo
                  </button>
                }
              />
            )

          return (
            <Row
              key={ask.id}
              wrap
              icon={
                <span className="relative">
                  <MessageCircleQuestion className="size-4" />
                  <span className="absolute -top-1 -right-1.5 size-2 rounded-full bg-action-primary ring-2 ring-[rgb(var(--color-surface-sheet))]" />
                </span>
              }
              title={ask.question}
              note={`Asked ${fromNow(ask.askedAt)}`}
              expanded={expanded}
              onClick={() => setOpenId(expanded ? null : ask.id)}
              end={<Chevron open={expanded} />}
            >
              {expanded && (
                <div className={clsx('flex flex-wrap gap-1.5', underTitle)}>
                  {ask.options?.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={chip}
                      onClick={() => {
                        setDone((d) => ({ ...d, [ask.id]: option }))
                        toast.success('Answer sent', option)
                      }}
                    >
                      {option}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => onOpen(request)}
                    className="h-7 px-2 text-[12px] text-tertiary hover:text-main"
                  >
                    Reply in chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setDone((d) => ({ ...d, [ask.id]: '' }))}
                    className="h-7 px-2 text-[12px] text-tertiary hover:text-main"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </Row>
          )
        })}
      </ul>
    </Section>
  )
}

/* ---------- Goals ---------- */

type Goal = {
  id: string
  title: string
  objective: string
  progress: string
  state: 'active' | 'paused' | 'stopped' | 'completed'
  workState: string
  nextRunAt: string | null
  revision: number
  /** A Group Chat's Goal: the Bot that keeps it moving. */
  coordinatorId?: string
}

const goalsPath = (sessionId: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/goals`

/** A chat's Goals, under the production section's query key so both stay in step. */
export function useGoals(sessionId: string) {
  return useQuery({
    queryKey: ['workspace-goals', TEAM, sessionId],
    queryFn: () => request<{ goals: Goal[] }>(withQuery(goalsPath(sessionId), { teamId: TEAM })),
  })
}

export function useRoutines(sessionId: string) {
  return useQuery({
    queryKey: ['ssr-triggers', TEAM, sessionId],
    queryFn: () => api.agentListTriggers(TEAM, sessionId),
  })
}

/** How far along, as a small ring. */
function Ring({ ratio, label, live }: { ratio: number; label: string; live: boolean }) {
  const length = 2 * Math.PI * 7

  return (
    <span className="flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-tertiary">
      {label}
      <svg viewBox="0 0 18 18" className="size-[18px] -rotate-90" aria-hidden>
        <circle
          cx="9"
          cy="9"
          r="7"
          fill="none"
          strokeWidth="2.5"
          style={{ stroke: 'rgb(var(--color-line-control))' }}
        />
        <circle
          cx="9"
          cy="9"
          r="7"
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - ratio)}
          className={clsx('transition-[stroke-dashoffset] duration-500', live && 'text-success')}
          style={{ stroke: live ? 'currentColor' : 'rgb(var(--color-text-tertiary))' }}
        />
      </svg>
    </span>
  )
}

/** `members`: a Group Chat's Bots, any of which may coordinate a Goal. */
export function GoalsSection({
  sessionId,
  members,
}: {
  sessionId: string
  members?: ChannelAgent[]
}) {
  const { data, refetch } = useGoals(sessionId)
  const [openId, setOpenId] = useState<string | null>(null)
  const goals = data?.goals ?? []

  async function change(
    goal: Goal,
    update: { state: 'active' | 'paused' | 'stopped' } | { coordinator_id: string },
  ) {
    const endpoint = `${goalsPath(sessionId)}/${encodeURIComponent(goal.id)}${'coordinator_id' in update ? '/coordinator' : ''}`

    try {
      await request(withQuery(endpoint, { teamId: TEAM }), 'PATCH', {
        ...update,
        expected_revision: goal.revision,
      })
      await refetch()
    } catch (error) {
      toast.apiError('Could not update the Goal', error)
    }
  }

  if (!goals.length) return null

  return (
    <Section
      id="goals"
      title="Goals"
      count={goals.filter((goal) => goal.state === 'active').length}
    >
      <ul>
        {goals.map((goal) => {
          const [done = 0, total = 0] =
            /(\d+) of (\d+)/.exec(goal.progress)?.slice(1).map(Number) ?? []
          const finished = goal.state === 'completed'
          const ratio = total ? done / total : 0
          const live = goal.state === 'active' || goal.state === 'paused'
          const expanded = openId === goal.id
          const note = {
            active: `Next check ${fromNow(goal.nextRunAt)}`,
            paused: 'Paused',
            stopped: 'Stopped',
            completed: 'Done',
          }[goal.state]

          return (
            <Row
              key={goal.id}
              icon={finished ? <Check /> : <Target />}
              title={goal.title}
              note={note}
              muted={!live && !finished}
              expanded={expanded}
              onClick={() => setOpenId(expanded ? null : goal.id)}
              end={
                // A finished Goal says Done and wears a check; a full ring would only repeat it.
                !finished && (
                  <Ring
                    ratio={ratio}
                    label={total ? `${done}/${total}` : ''}
                    live={goal.state === 'active'}
                  />
                )
              }
            >
              {expanded && (
                <div className={clsx('text-[12px] leading-5', underTitle)}>
                  <p className="text-secondary">{goal.objective}</p>
                  <p className="text-tertiary">{goal.progress}</p>
                  {live && (
                    <div className="mt-2 flex gap-1.5">
                      <button
                        type="button"
                        className={chip}
                        onClick={() =>
                          void change(goal, {
                            state: goal.state === 'paused' ? 'active' : 'paused',
                          })
                        }
                      >
                        {goal.state === 'paused' ? 'Resume' : 'Pause'}
                      </button>
                      <button
                        type="button"
                        className={chip}
                        onClick={() => void change(goal, { state: 'stopped' })}
                      >
                        Stop
                      </button>
                    </div>
                  )}
                  {live && members && goal.coordinatorId && (
                    <div
                      role="group"
                      aria-label="Coordinator"
                      className="mt-2 flex flex-wrap items-center gap-1.5"
                    >
                      <span className="mr-0.5 text-tertiary">Coordinator</span>
                      {members.map((bot) => (
                        <button
                          key={bot.sessionId}
                          type="button"
                          aria-pressed={goal.coordinatorId === bot.sessionId}
                          onClick={() => void change(goal, { coordinator_id: bot.sessionId })}
                          className={clsx(
                            chip,
                            'pl-1 aria-pressed:bg-state-selected aria-pressed:font-medium',
                          )}
                        >
                          <AgentAvatar
                            agentId={bot.sessionId}
                            avatar={bot.avatar}
                            avatarBackground={bot.avatarBackground}
                            provider={bot.provider}
                            size={20}
                            showBadge={false}
                          />
                          {bot.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Row>
          )
        })}
      </ul>
    </Section>
  )
}

/* ---------- Routines ---------- */

function every(seconds = 0) {
  return seconds >= 3600 ? `Every ${seconds / 3600} h` : `Every ${Math.round(seconds / 60)} min`
}

/** Which of a Group Chat's Bots runs a routine: one by name, or whichever is free. */
function runBy(executor: string | undefined, members: ChannelAgent[]) {
  if (!executor) return ''
  if (executor === 'auto') return 'Run by any Bot'

  return `Run by ${members.find((bot) => bot.sessionId === executor)?.title ?? 'a removed Bot'}`
}

function schedule(trigger: AgentTrigger) {
  if (trigger.triggerType === 'heartbeat') return every(trigger.heartbeatIntervalSeconds)
  if (trigger.loopSchedule) return every(trigger.loopSchedule.intervalSeconds)

  return trigger.scheduleDescription ?? trigger.cronExpression ?? trigger.triggerType
}

/** `members`: a Group Chat's Bots, one of which runs each routine. */
export function RoutineSection({
  sessionId,
  members,
}: {
  sessionId: string
  members?: ChannelAgent[]
}) {
  const { data = [], refetch } = useRoutines(sessionId)

  async function setEnabled(trigger: AgentTrigger, enabled: boolean) {
    try {
      await api.agentUpdateTrigger(trigger.id, { enabled }, TEAM)
      await refetch()
    } catch (error) {
      toast.apiError('Could not update the routine', error)
    }
  }

  if (!data.length) return null

  return (
    <Section id="routine" title="Routines" count={data.filter((each) => each.enabled).length}>
      <ul>
        {data.map((trigger) => {
          const loop = trigger.loopSchedule

          return (
            <Row
              key={trigger.id}
              icon={loop ? <Repeat /> : <Clock />}
              title={trigger.name}
              muted={!trigger.enabled}
              note={[
                schedule(trigger),
                trigger.enabled && trigger.nextRunAt && `next ${fromNow(trigger.nextRunAt)}`,
                loop?.maxRuns && `${trigger.loopProgress?.runs ?? 0} of ${loop.maxRuns} runs`,
                members && runBy(trigger.groupRoutineExecutor, members),
              ]
                .filter(Boolean)
                .join(' · ')}
              end={
                <Switch
                  checked={trigger.enabled}
                  onChange={(on) => void setEnabled(trigger, on)}
                  label={trigger.name}
                />
              }
            />
          )
        })}
      </ul>
    </Section>
  )
}

/* ---------- Tools ---------- */

type Grant = {
  key: string
  icon: ReactNode
  label: string
  detail: string
  on: boolean
  toggle: (on: boolean) => void
  live?: boolean
}

function toggleId(list: string[] | undefined, id: string, on: boolean) {
  return on ? [...(list ?? []), id] : (list ?? []).filter((each) => each !== id)
}

function grantsOf({ options, value, onChange }: CredentialSelectorControl): Grant[] {
  // shortcut: lists the providers the gallery's sample team has; the rest stay in the production menu.
  return [
    ...(options.githubInstallations ?? []).map((each) => ({
      key: each.installationId,
      icon: <GitBranch />,
      label: 'GitHub',
      detail: each.accountLogin,
      on: value.githubInstallationIds.includes(each.installationId),
      toggle: (on: boolean) =>
        onChange({
          ...value,
          githubInstallationIds: toggleId(value.githubInstallationIds, each.installationId, on),
        }),
    })),
    ...(options.composioConnections ?? []).map((each) => ({
      key: each.id,
      icon: <Plug />,
      label: each.label,
      detail: each.scope === 'team' ? 'Team' : 'Personal',
      on: value.composioConnectionIds?.includes(each.id) ?? false,
      toggle: (on: boolean) =>
        onChange({
          ...value,
          composioConnectionIds: toggleId(value.composioConnectionIds, each.id, on),
        }),
    })),
    ...(options.devices ?? []).map((each) => ({
      key: each.deviceId,
      icon: <Laptop />,
      label: each.label,
      detail: each.available ? 'Online' : 'Offline',
      live: each.available,
      on: value.deviceIds.includes(each.deviceId),
      toggle: (on: boolean) =>
        onChange({ ...value, deviceIds: toggleId(value.deviceIds, each.deviceId, on) }),
    })),
  ]
}

/** A Bot's presence in a row's note, in the production member list's words. */
/** What the Bot may use, one switch each. */
export function ToolsSection({
  credentials,
}: {
  credentials: CredentialSelectorControl | undefined
}) {
  if (!credentials) return null
  const grants = grantsOf(credentials)

  return (
    <Section id="tools" title="Tools" count={grants.filter((grant) => grant.on).length}>
      <ul>
        {grants.map((grant) => (
          <Row
            key={grant.key}
            icon={
              <span className="relative [&>svg]:size-4">
                {grant.icon}
                {grant.live !== undefined && <LiveDot live={grant.live} />}
              </span>
            }
            title={grant.label}
            note={grant.detail}
            muted={!grant.on}
            end={
              <Switch
                checked={grant.on}
                onChange={grant.toggle}
                disabled={credentials.saving}
                label={`${grant.label} access`}
              />
            }
          />
        ))}
      </ul>
    </Section>
  )
}

/* ---------- Access ---------- */

/** Auto mode or Full access, as one switch: no block of its own. */
export function AccessToggle({
  bypass,
}: {
  /** Undefined until the Bot's mode loads. */
  bypass: { active: boolean | undefined; onSelect: (bypass: boolean) => void } | undefined
}) {
  if (bypass?.active === undefined) return null

  return (
    <section id="ssr-access" aria-label="Access" className="ssr-sec">
      <ul className="ssr-group">
        <Row
          icon={bypass.active ? <Zap /> : <ShieldCheck />}
          title="Full access"
          note={bypass.active ? 'Runs every step without asking' : 'Asks before risky steps'}
          end={<Switch checked={bypass.active} onChange={bypass.onSelect} label="Full access" />}
        />
      </ul>
    </section>
  )
}
