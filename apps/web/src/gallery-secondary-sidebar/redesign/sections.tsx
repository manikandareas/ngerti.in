import { clsx } from 'clsx'
import { Check, MessageCircleQuestion, Target } from 'lucide-react'
import { useState } from 'react'
import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { toast } from '../../components/ui/toast'
import { request, withQuery } from '../../workspace-request'
import { TEAM } from '../fixtures'
import type { ChannelAgent } from '../../api'
import type { SessionInputRequest } from '../../components/agent/summary/sessionInputRequests'
import { chip, Row, Section, Chevron, LiveDot } from '../../components/secondary-sidebar/rows'
import { fromNow } from '../../components/secondary-sidebar/rowLabels'

import { useGoals, goalsPath } from './useGoals.ts'
import type { Goal } from './useGoals.ts'

export { Row, Section, Chevron, LiveDot }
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
            /\b(\d+) of (\d+)\b/.exec(goal.progress)?.slice(1).map(Number) ?? []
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

export { RoutineSection } from './RoutineSection'
export { ToolsSection, AccessToggle } from './ToolSections'
