import { Clock, Loader2, Repeat } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { api } from '../../../api'
import { t } from '../../../i18n'
import { usesWorkspaceClient } from '../../../workspace-client'
import { request, withQuery } from '../../../workspace-request'
import { nextOccurrencesAfter } from '../../../views/triggers/calendar/occurrences'
import { scheduleSummary } from '../../../views/triggers/cron'
import { Switch } from '../../ui/Switch'
import { Button } from '../../ui/button'
import { Tooltip } from '../../ui/tooltip'
import { toast } from '../../ui/toast'

import { Empty } from '../../secondary-sidebar/rows'

import { SummarySection } from './ChatSummaryRows'
import { ProactiveWatches } from './ProactiveWatches'

import type { AgentTrigger, UpdateAgentTriggerInput } from '../../../api/agent-trigger-types'
import type { FormEvent } from 'react'

/** The latest urgent alerts the user has not yet marked "not urgent", newest first. */
function urgentTopics(trigger: AgentTrigger) {
  const marked = new Set(trigger.proactive?.notUrgent?.map((item) => item.key))
  const seen = new Set<string>()
  return (trigger.proactive?.topics ?? [])
    .toReversed()
    .filter((topic) => {
      if (topic.priority !== 'urgent' || marked.has(topic.key) || seen.has(topic.key)) return false
      seen.add(topic.key)
      return true
    })
    .slice(0, 3)
}

function nextRunLabel(trigger: AgentTrigger): string {
  if (trigger.loopProgress?.reason === 'condition_met') return t('Completed · File verified')
  if (trigger.loopProgress?.reason === 'run_limit') return t('Completed · Run limit reached')
  if (trigger.loopProgress?.reason === 'safety_limit') return t('Paused · Review before resuming')
  // Why Ngertiin paused it, when it did.
  if (!trigger.enabled) return trigger.executionAuthorizationError ?? t('Paused')
  if (trigger.loopInProgress) return t('Checking…')
  if (trigger.nextRunAt)
    return t('Next: {time}', { time: new Date(trigger.nextRunAt).toLocaleString() })
  if (trigger.triggerType === 'webhook') return t('Waiting for webhook')

  return t('No upcoming runs')
}

export function ChatSummaryTriggers({
  teamId,
  sessionId,
  canCreateHeartbeat,
  groupRoutineBots,
  isPersonalLocalComputer,
}: {
  teamId: string
  sessionId: string
  canCreateHeartbeat?: boolean
  groupRoutineBots?: { sessionId: string; title: string }[]
  /** True when the target session is bound to a personal laptop (`This computer` / `Other computer`). */
  isPersonalLocalComputer?: boolean
}) {
  const [triggers, setTriggers] = useState<AgentTrigger[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState(false)
  const [pending, setPending] = useState<Set<string>>(new Set())
  const [creating, setCreating] = useState<'heartbeat' | 'loop' | null>(null)
  const [selfPaced, setSelfPaced] = useState(false)
  const [saving, setSaving] = useState(false)
  const mounted = useRef(true)
  const revision = useRef(0)
  const updating = useRef(new Set<string>())

  useEffect(() => {
    mounted.current = true
    let active = true
    let timer: ReturnType<typeof setTimeout>

    async function refresh() {
      let interval = 30_000
      try {
        const requestedRevision = revision.current
        const rows = await api.agentListTriggers(teamId, sessionId)
        if (
          rows.some(
            (row) => row.enabled && (row.triggerType === 'heartbeat' || row.triggerType === 'loop'),
          )
        )
          interval = 5_000

        if (active && requestedRevision === revision.current && updating.current.size === 0) {
          setTriggers(rows)
          setLoaded(true)
          setError(false)
        }
      } catch {
        if (active) setError(true)
      } finally {
        if (active) timer = setTimeout(() => void refresh(), interval)
      }
    }
    void refresh()

    return () => {
      active = false
      mounted.current = false
      clearTimeout(timer)
    }
  }, [teamId, sessionId])


  async function update(trigger: AgentTrigger, patch: UpdateAgentTriggerInput) {
    if (updating.current.has(trigger.id)) return
    revision.current++
    updating.current.add(trigger.id)
    setPending(new Set(updating.current))
    try {
      const updated = await api.agentUpdateTrigger(trigger.id, patch, teamId)

      if (mounted.current) {
        setTriggers((current) =>
          current.map((row) =>
            row.id === trigger.id
              ? {
                  ...row,
                  enabled: updated.enabled,
                  groupRoutineExecutor: updated.groupRoutineExecutor,
                  proactive: updated.proactive,
                  loopProgress: updated.loopProgress,
                  loopInProgress: updated.loopInProgress,
                  executionAuthorizationError: updated.executionAuthorizationError,
                  nextRunAt:
                    row.triggerType === 'heartbeat' || row.triggerType === 'loop'
                      ? (updated.nextRunAt ?? null)
                      : updated.enabled && row.triggerType === 'cron'
                        ? nextOccurrencesAfter(
                            row.cronExpression ?? '',
                            new Date(),
                            1,
                            row.timeZone,
                          )[0]?.toISOString()
                        : null,
                }
              : row,
          ),
        )
        setError(false)
      }
    } catch {
      if (mounted.current) setError(true)
    } finally {
      revision.current++
      updating.current.delete(trigger.id)
      if (mounted.current) setPending(new Set(updating.current))
    }
  }

  async function saveRoutine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !creating) return
    const fields = new FormData(event.currentTarget)

    setSaving(true)
    revision.current++
    try {
      const created = await request<AgentTrigger>('/agent/triggers', 'POST', {
        teamId,
        targetSessionId: sessionId,
        triggerType: creating,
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
      if (mounted.current) {
        setTriggers((current) => [
          { ...created, canManage: true },
          ...current.filter((row) => row.id !== created.id),
        ])
        setCreating(null)
        setError(false)
      }
    } catch (err) {
      toast.apiError(t('Could not create the Routine'), err)
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  async function markNotUrgent(trigger: AgentTrigger, topicKey: string) {
    try {
      const updated = await request<AgentTrigger>(
        withQuery(`/agent/triggers/${trigger.id}/proactive/not-urgent`, { teamId }),
        'POST',
        { topicKey },
      )
      if (mounted.current)
        setTriggers((current) =>
          current.map((row) => (row.id === trigger.id ? { ...row, proactive: updated.proactive } : row)),
        )
    } catch (err) {
      toast.apiError(t('Could not update this Routine'), err)
    }
  }

  async function checkNow(trigger: AgentTrigger) {
    try {
      await request(withQuery(`/agent/triggers/${trigger.id}/test-fire`, { teamId }), 'POST', {})
      toast.success(t('Routine check queued'))
    } catch (err) {
      toast.apiError(t('Could not queue the Routine check'), err)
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

  return (
    <SummarySection title={t('Routines')}>
      {error && (
        <p role="alert" className="px-2.5 py-2 text-[12px] text-status-danger">
          {t('Could not load or update this Routine. Try again.')}
        </p>
      )}
      {!loaded && !error && (
        <Empty compact icon={<Loader2 className="animate-spin" />} title={t('Loading…')} />
      )}
      {loaded && triggers.length === 0 && (
        <Empty
          compact
          icon={<Repeat />}
          title={t('No routines yet')}
          note={
            groupRoutineBots?.length === 0
              ? t('Add a Bot you own to schedule recurring work.')
              : t('Checks that run on a schedule show here.')
          }
        />
      )}
      {triggers.map((trigger) => (
        <div key={trigger.id} className="flex items-start gap-3 rounded-xl px-2.5 py-2">
          <span className="ssr-icon flex size-8 shrink-0 items-center justify-center rounded-[10px] text-main">
            {trigger.loopSchedule ? <Repeat className="size-4" /> : <Clock className="size-4" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="break-words text-[13px] font-medium leading-[18px] text-main">
              {trigger.name}
            </p>
            <p className="text-[11.5px] leading-4 text-tertiary">
              {trigger.triggerType === 'heartbeat' || trigger.triggerType === 'loop'
                ? scheduleSummary(trigger)
                : (trigger.scheduleDescription ?? scheduleSummary(trigger))}
            </p>
            <p className="text-[11.5px] leading-4 text-tertiary">{nextRunLabel(trigger)}</p>
            {trigger.groupRoutineExecutor && groupRoutineBots && (
              <label className="my-1 grid gap-1 text-xs">
                {t('Bot')}
                <select
                  className="rounded-md border border-line-control bg-surface p-1.5"
                  value={trigger.groupRoutineExecutor}
                  disabled={
                    !trigger.canManage || !groupRoutineBots.length || pending.has(trigger.id)
                  }
                  onChange={(event) =>
                    void update(trigger, { groupRoutineExecutor: event.target.value })
                  }
                >
                  {trigger.groupRoutineExecutor !== 'auto' &&
                    !groupRoutineBots.some(
                      (bot) => bot.sessionId === trigger.groupRoutineExecutor,
                    ) && (
                      <option value={trigger.groupRoutineExecutor} disabled>
                        {t('Bot unavailable')}
                      </option>
                    )}
                  {executorOptions}
                </select>
              </label>
            )}
            {trigger.proactive && (
              <div className="my-1 grid gap-1 text-xs">
                {t('Active hours')}
                <div className="flex items-center gap-1.5">
                  {(['from', 'until'] as const).map((end) => (
                    <select
                      key={end}
                      aria-label={end === 'from' ? t('Start') : t('End')}
                      className="rounded-md border border-line-control bg-surface p-1.5 tabular-nums"
                      value={trigger.proactive?.activeHours[end]}
                      disabled={!trigger.canManage || pending.has(trigger.id)}
                      onChange={(event) => {
                        const activeHours = trigger.proactive?.activeHours
                        if (!activeHours) return
                        const next = { ...activeHours, [end]: Number(event.target.value) }
                        if (next.from !== next.until)
                          void update(trigger, { proactiveActiveHours: next })
                      }}
                    >
                      {Array.from({ length: 24 }, (_, i) => (end === 'from' ? i : i + 1)).map(
                        (hour) => (
                          <option key={hour} value={hour}>
                            {`${String(hour).padStart(2, '0')}:00`}
                          </option>
                        ),
                      )}
                    </select>
                  ))}
                  {trigger.timeZone && <span className="text-tertiary">{trigger.timeZone}</span>}
                </div>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={trigger.proactive.mail !== false}
                    disabled={!trigger.canManage || pending.has(trigger.id)}
                    onChange={(event) => void update(trigger, { proactiveMail: event.target.checked })}
                  />
                  {t('Watch new email')}
                </label>
                <ProactiveWatches
                  teamId={teamId}
                  triggerId={trigger.id}
                  canManage={trigger.canManage}
                />
                {urgentTopics(trigger).length > 0 && (
                  <div className="mt-1 grid gap-1">
                    {t('Recent urgent alerts')}
                    {urgentTopics(trigger).map((topic) => (
                      <div key={topic.key} className="flex items-center gap-2 text-tertiary">
                        <span className="min-w-0 flex-1 break-words">
                          {topic.summary ?? topic.key}
                        </span>
                        {trigger.canManage && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void markNotUrgent(trigger, topic.key)}
                          >
                            {t('Not urgent')}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {trigger.loopSchedule && (
              <p className="text-xs text-tertiary">
                {trigger.loopSchedule.maxRuns
                  ? t('Runs {count}/{limit}', {
                      count: trigger.loopProgress?.runs ?? 0,
                      limit: trigger.loopSchedule.maxRuns,
                    })
                  : t('Runs {count}', { count: trigger.loopProgress?.runs ?? 0 })}
                {trigger.loopSchedule.selfPaced &&
                  trigger.loopDelaySeconds &&
                  ` · ${t('Current interval {seconds}s', { seconds: trigger.loopDelaySeconds })}`}
              </p>
            )}
            {trigger.heartbeatOutcome === 'quiet' && trigger.lastRunAt && (
              <p className="text-xs text-tertiary">
                {t('No change at {time}', { time: new Date(trigger.lastRunAt).toLocaleString() })}
              </p>
            )}
            {trigger.heartbeatOutcome === 'failed' && (
              <p className="text-xs text-tertiary">{t('Last check failed')}</p>
            )}
            {usesWorkspaceClient &&
              (trigger.triggerType === 'heartbeat' || trigger.triggerType === 'loop') &&
              trigger.canManage &&
              trigger.enabled && (
                <Button size="sm" variant="ghost" onClick={() => void checkNow(trigger)}>
                  {t('Check now')}
                </Button>
              )}
          </div>
          {!['condition_met', 'run_limit'].includes(trigger.loopProgress?.reason ?? '') && (
            <Switch
              checked={trigger.enabled}
              label={t('Enable {name}', { name: trigger.name })}
              disabled={!trigger.canManage || pending.has(trigger.id)}
              onChange={(enabled) => void update(trigger, { enabled })}
            />
          )}
        </div>
      ))}
      {usesWorkspaceClient &&
        canCreateHeartbeat &&
        (creating ? (
          <form
            key={creating}
            className="grid gap-2 py-2 text-xs"
            onSubmit={(event) => void saveRoutine(event)}
          >
            {isPersonalLocalComputer && (
              <Tooltip content={t('May be offline when the laptop sleeps')}>
                <span className="w-fit text-[11.5px] text-warning">{t('Runs on this laptop')}</span>
              </Tooltip>
            )}
            <label className="grid gap-1">
              {t('Name')}
              <input
                name="name"
                className="rounded-md border border-line-control bg-surface p-1.5"
                maxLength={100}
                required
              />
            </label>
            {groupRoutineBots && (
              <label className="grid gap-1">
                {t('Bot')}
                <select
                  name="executor"
                  defaultValue="auto"
                  className="rounded-md border border-line-control bg-surface p-1.5"
                >
                  {executorOptions}
                </select>
              </label>
            )}
            <label className="grid gap-1">
              {creating === 'loop' ? t('Check every (seconds)') : t('Check every (minutes)')}
              <input
                name="interval"
                type="number"
                min={1}
                max={creating === 'loop' ? 31_536_000 : 525600}
                defaultValue={creating === 'loop' ? 60 : 15}
                className="rounded-md border border-line-control bg-surface p-1.5"
                required
              />
            </label>
            {creating === 'loop' && (
              <details className="rounded-md border border-line-control p-2">
                <summary className="cursor-pointer">{t('Pacing and completion')}</summary>
                <div className="mt-2 grid gap-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selfPaced}
                      onChange={(event) => setSelfPaced(event.target.checked)}
                    />
                    {t('Slow down when results repeat')}
                  </label>
                  {selfPaced && (
                    <label className="grid gap-1">
                      {t('Longest interval (seconds)')}
                      <input
                        name="maxInterval"
                        type="number"
                        min={1}
                        max={31_536_000}
                        className="rounded-md border border-line-control bg-surface p-1.5"
                      />
                    </label>
                  )}
                  <label className="grid gap-1">
                    {t('Maximum runs')}
                    <input
                      name="maxRuns"
                      type="number"
                      min={1}
                      max={10_000}
                      className="rounded-md border border-line-control bg-surface p-1.5"
                    />
                  </label>
                  <label className="grid gap-1">
                    {t('Completion file name')}
                    <input
                      name="artifactName"
                      maxLength={160}
                      className="rounded-md border border-line-control bg-surface p-1.5"
                    />
                  </label>
                  <label className="grid gap-1">
                    {t('Required file contents')}
                    <textarea
                      name="exactText"
                      rows={2}
                      maxLength={16_384}
                      className="rounded-md border border-line-control bg-surface p-1.5"
                    />
                  </label>
                </div>
              </details>
            )}
            <label className="grid gap-1">
              {t('What to check')}
              <textarea
                name="instructions"
                rows={3}
                className="rounded-md border border-line-control bg-surface p-1.5"
                required
              />
            </label>
            <div className="flex flex-wrap gap-1">
              <Button type="submit" size="sm" disabled={saving}>
                {creating === 'loop' ? t('Create Loop') : t('Create heartbeat')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => setCreating(null)}
              >
                {t('Cancel')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" onClick={() => setCreating('heartbeat')}>
              {t('New heartbeat')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setSelfPaced(false)
                setCreating('loop')
              }}
            >
              {t('New Loop')}
            </Button>
          </div>
        ))}
    </SummarySection>
  )
}
