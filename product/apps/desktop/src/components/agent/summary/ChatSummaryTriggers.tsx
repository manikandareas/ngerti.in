import { useEffect, useRef, useState } from 'react'

import { api } from '../../../api'
import { t } from '../../../i18n'
import { usesWorkspaceClient } from '../../../workspace-client'
import { request, withQuery } from '../../../workspace-request'
import { nextOccurrencesAfter } from '../../../views/triggers/calendar/occurrences'
import { scheduleSummary } from '../../../views/triggers/cron'
import { Switch } from '../../ui/Switch'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'

import { SummarySection } from './ChatSummaryRows'

import type { AgentTrigger, UpdateAgentTriggerInput } from '../../../api/agent-trigger-types'
import type { FormEvent } from 'react'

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
}: {
  teamId: string
  sessionId: string
  canCreateHeartbeat?: boolean
  groupRoutineBots?: { sessionId: string; title: string }[]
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
    <SummarySection title={t('Routine')}>
      {error && (
        <p role="alert" className="text-xs text-status-danger">
          {t('Could not load or update this Routine. Try again.')}
        </p>
      )}
      {!loaded && !error && <p className="text-xs text-tertiary">{t('Loading…')}</p>}
      {loaded && triggers.length === 0 && (
        <p className="text-xs text-tertiary">
          {groupRoutineBots?.length === 0
            ? t('Add a Bot you own to schedule recurring work.')
            : t('No routines scheduled.')}
        </p>
      )}
      {triggers.map((trigger) => (
        <div key={trigger.id} className="flex items-start gap-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="break-words text-[13px] text-main">{trigger.name}</p>
            <p className="mt-1 text-xs leading-5 text-tertiary">
              {trigger.triggerType === 'heartbeat' || trigger.triggerType === 'loop'
                ? scheduleSummary(trigger)
                : (trigger.scheduleDescription ?? scheduleSummary(trigger))}
            </p>
            <p className="text-xs leading-5 text-tertiary">{nextRunLabel(trigger)}</p>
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
