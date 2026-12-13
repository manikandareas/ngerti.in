import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { viewerTimeZone } from '../../views/triggers/cronTime'
import { request } from '../../workspace-request'
import { Button } from '../ui/button'
import { AppSelect } from '../ui/select'
import { toast } from '../ui/toast'
import type { FormEvent } from 'react'
import type { CodeJobsProps } from './CodeJobs'

type Schedule = 'once' | 'daily' | 'weekly' | 'custom' | 'webhook'
const field =
  'min-w-0 w-full rounded-md border border-line-control bg-surface px-2 py-1.5 text-xs text-main'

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
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving || !ready) return
    const form = new FormData(event.currentTarget)
    const read = (name: string) => {
      const field = form.get(name)

      return typeof field === 'string' ? field.trim() : ''
    }
    const at = new Date(read('at'))

    if (schedule === 'once' && (!Number.isFinite(at.getTime()) || at.getTime() <= Date.now())) {
      setWarning(t('Choose a future date and time.'))

      return
    }
    const [hour, minute] = read('time').split(':').map(Number)
    const cron =
      schedule === 'custom'
        ? read('cron')
        : [minute, hour, '*', '*', schedule === 'weekly' ? weekday : '*'].join(' ')

    setSaving(true)
    try {
      await request('/agent/triggers', 'POST', {
        teamId,
        targetSessionId: task.sessionId,
        name: read('name'),
        messageTemplate: read('instructions'),
        dedupeKey: 'code-' + id,
        triggerType: scheduled ? 'cron' : 'webhook',
        ...(scheduled
          ? schedule === 'once'
            ? { onceAt: at.toISOString() }
            : { cronExpression: cron, timeZone: zone }
          : {}),
        projectPolicy: {
          target: isolated ? 'new-worktree' : 'current',
          projectId: task.workspace?.projectId,
          workspaceId: task.workspace?.workspaceId,
          resumeAtReset: scheduled && form.has('retry'),
        },
      })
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
          <input
            className={field}
            name="name"
            maxLength={100}
            required
            placeholder={t('Weekly project check')}
          />
        </label>
        <label className="grid gap-1">
          {t('Instructions')}
          <textarea
            className={field}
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
          <input
            aria-label={t('Run at')}
            name="at"
            className={field}
            type="datetime-local"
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
          <input
            aria-label={t('Time')}
            className={field}
            name="time"
            type="time"
            defaultValue="09:00"
            required
          />
        )}
        {schedule === 'custom' && (
          <input
            className={field}
            aria-label={t('Cron expression')}
            name="cron"
            placeholder="0 9 * * 1-5"
            required
          />
        )}
        {scheduled ? (
          <p className="text-tertiary">
            {zone}
            {!ready && !available.isLoading && ' · ' + t('Scheduler unavailable')}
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
            <input name="retry" type="checkbox" />
            <span>
              {t(
                'If usage runs out, wait for a known reset on this connection. Stop cancels the wait.',
              )}
            </span>
          </label>
        )}
        <p>{t('Runs as you with this runtime and connection. Usage may incur charges.')}</p>
        {warning && <span role="alert">{warning}</span>}
        <div className="flex flex-wrap justify-end gap-1">
          <Button size="sm" type="button" variant="secondary" onClick={close}>
            {t('Cancel')}
          </Button>
          <Button size="sm" type="submit" disabled={!ready || (isolated && !canIsolate)}>
            {saving ? t('Saving…') : t('Save routine')}
          </Button>
        </div>
      </fieldset>
    </form>
  )
}
