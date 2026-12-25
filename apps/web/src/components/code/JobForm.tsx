import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { viewerTimeZone } from '../../views/triggers/cronTime'
import { request } from '../../workspace-request'
import { RoutineImpact, SavePaused } from '../routine-impact/RoutineImpact'
import { useRoutineImpact } from '../routine-impact/useRoutineImpact'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Input } from '../ui/input'
import { AppSelect } from '../ui/select'
import { Textarea } from '../ui/textarea'
import { toast } from '../ui/toast'

import type { CodeJobsProps } from './CodeJobs'
import type { AgentTrigger } from '../../api'
import type { RoutineSchedule } from '../routine-impact/impact'
import type { SubmitEvent } from 'react'

type Schedule = 'once' | 'daily' | 'weekly' | 'custom' | 'webhook'
type Draft = Record<'at' | 'time' | 'weekday' | 'custom' | 'zone', string> & { schedule: Schedule }

function jobSchedule({ schedule, at, time, weekday, custom, zone }: Draft): RoutineSchedule {
  if (schedule === 'webhook') return { kind: 'webhook' }
  if (schedule === 'once') return { kind: 'once', at: Date.parse(at) }
  if (schedule === 'custom') return { kind: 'cron', expression: custom.trim(), timeZone: zone }
  const [hour, minute] = time.split(':').map(Number)
  const days = schedule === 'weekly' ? weekday : '*'

  return { kind: 'cron', expression: [minute, hour, '*', '*', days].join(' '), timeZone: zone }
}

export function JobForm({
  teamId,
  task,
  canIsolate,
  close,
  created,
}: CodeJobsProps & { close: () => void; created: () => void }) {
  const zone = viewerTimeZone()
  const [schedule, setSchedule] = useState<Schedule>('once')
  const [isolated, setIsolated] = useState(false)
  const [weekday, setWeekday] = useState('1')
  const [at, setAt] = useState('')
  const [time, setTime] = useState('09:00')
  const [custom, setCustom] = useState('')
  const [saving, setSaving] = useState(false)
  const [warning, setWarning] = useState('')
  const [id, setId] = useState(() => crypto.randomUUID())
  const available = useQuery({
    queryKey: [...queryKeys.team(teamId), 'scheduler'],
    queryFn: () => request<{ cronEnabled: boolean }>('/agent/triggers/scheduler-status'),
    retry: false,
  })
  const scheduled = schedule !== 'webhook'
  const ready = !scheduled || available.data?.cronEnabled === true
  const planned = jobSchedule({ schedule, at, time, weekday, custom, zone })
  const impact = useRoutineImpact(teamId, planned, task.runtimeId)
  const save = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving || !ready) return
    const form = new FormData(event.currentTarget, event.nativeEvent.submitter)
    const enabled = !form.has('paused')
    const read = (name: string) => {
      const field = form.get(name)

      return typeof field === 'string' ? field.trim() : ''
    }

    if (planned.kind === 'once' && (Number.isNaN(planned.at) || planned.at <= Date.now())) {
      setWarning(t('Choose a future date and time.'))

      return
    }

    setSaving(true)
    try {
      const saved = await request<AgentTrigger>('/agent/triggers', 'POST', {
        teamId,
        targetSessionId: task.sessionId,
        name: read('name'),
        messageTemplate: read('instructions'),
        enabled,
        dedupeKey: `code-${id}`,
        triggerType: scheduled ? 'cron' : 'webhook',
        ...(planned.kind === 'once' ? { onceAt: new Date(planned.at).toISOString() } : {}),
        ...(planned.kind === 'cron'
          ? { cronExpression: planned.expression, timeZone: planned.timeZone }
          : {}),
        projectPolicy: {
          target: isolated ? 'new-worktree' : 'current',
          projectId: task.workspace?.projectId,
          workspaceId: task.workspace?.workspaceId,
          resumeAtReset: scheduled && form.has('retry'),
        },
      })

      // A retry returns the first attempt's Routine, which may have the other choice.
      if (saved.enabled !== enabled) await api.agentUpdateTrigger(saved.id, { enabled }, teamId)
      created()
    } catch (error) {
      toast.apiError(t('Could not save this routine'), error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={(e) => void save(e)}
      onChange={() => {
        setId(crypto.randomUUID())
        setWarning('')
      }}
      className="rounded-lg border border-line-control p-3"
    >
      <fieldset disabled={saving} className="grid min-w-0 grid-cols-1 gap-3">
        <label className="grid gap-1">
          {t('Name')}
          <Input name="name" maxLength={100} required placeholder={t('Weekly project check')} />
        </label>
        <label className="grid gap-1">
          {t('Instructions')}
          <Textarea
            name="instructions"
            rows={3}
            required
            maxLength={50000}
            placeholder={t('Check recent changes and flag failing tests.')}
          />
        </label>
        <div className="grid gap-1">
          {t('Schedule')}
          <AppSelect
            size="sm"
            ariaLabel={t('Schedule')}
            value={schedule}
            onValueChange={(value) => {
              setSchedule(value as Schedule)
              setId(crypto.randomUUID())
            }}
            options={[
              { value: 'once', label: t('Once') },
              { value: 'daily', label: t('Daily') },
              { value: 'weekly', label: t('Weekly') },
              { value: 'custom', label: t('Custom cron') },
              { value: 'webhook', label: t('Webhook') },
            ]}
          />
        </div>
        {schedule === 'once' && (
          <Input
            aria-label={t('Run at')}
            type="datetime-local"
            value={at}
            onChange={(event) => setAt(event.target.value)}
            required
          />
        )}
        {schedule === 'weekly' && (
          <AppSelect
            size="sm"
            ariaLabel={t('Weekday')}
            value={weekday}
            onValueChange={(value) => {
              setWeekday(value)
              setId(crypto.randomUUID())
            }}
            options={[
              t('Sunday'),
              t('Monday'),
              t('Tuesday'),
              t('Wednesday'),
              t('Thursday'),
              t('Friday'),
              t('Saturday'),
            ].map((label, i) => ({ value: String(i), label }))}
          />
        )}
        {(schedule === 'daily' || schedule === 'weekly') && (
          <Input
            aria-label={t('Time')}
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            required
          />
        )}
        {schedule === 'custom' && (
          <Input
            aria-label={t('Cron expression')}
            placeholder="0 9 * * 1-5"
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            required
          />
        )}
        {scheduled ? (
          <p className="text-tertiary">
            {zone}
            {!ready && !available.isLoading && ` · ${t('Scheduler unavailable')}`}
          </p>
        ) : (
          <p>{t('The webhook URL and secret are available after you save.')}</p>
        )}
        <div className="grid gap-1">
          {t('Run in')}
          <AppSelect
            size="sm"
            ariaLabel={t('Run in')}
            value={isolated ? 'worktree' : 'current'}
            onValueChange={(value) => {
              setIsolated(value === 'worktree')
              setId(crypto.randomUUID())
            }}
            options={[
              { value: 'current', label: t('This Task and checkout') },
              ...(canIsolate || isolated
                ? [{ value: 'worktree', label: t('New Task and worktree per run') }]
                : []),
            ]}
          />
        </div>
        <p className="break-words text-tertiary">
          {isolated
            ? t('Starts from the current commit with no chat history. Trusted setup may run.')
            : task.workspace?.path}
        </p>
        {scheduled && (
          <label className="flex items-start gap-2">
            <Checkbox name="retry" />
            <span>
              {t(
                'If usage runs out, wait for a known reset on this connection. Stop cancels the wait.',
              )}
            </span>
          </label>
        )}
        <p>{t('Runs as you with this runtime and connection. Usage may incur charges.')}</p>
        <RoutineImpact impact={impact} />
        {warning && <span role="alert">{warning}</span>}
        <div className="flex flex-wrap justify-end gap-1">
          <Button size="sm" type="button" variant="secondary" onClick={close}>
            {t('Cancel')}
          </Button>
          <Button size="sm" type="submit" disabled={!ready || (isolated && !canIsolate)}>
            {saving ? t('Saving…') : t('Save routine')}
          </Button>
          <SavePaused impact={impact} disabled={!ready || (isolated && !canIsolate)} />
        </div>
      </fieldset>
    </form>
  )
}
