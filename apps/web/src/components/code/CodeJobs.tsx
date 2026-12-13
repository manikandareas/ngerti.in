import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Plus, RotateCw } from './icons'
import { useState } from 'react'
import { api } from '../../api'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { request, withQuery } from '../../workspace-request'
import { AppAlertDialog } from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { toast } from '../ui/toast'
import type { AgentConversation, AgentTrigger } from '../../api'
import { JobForm } from './JobForm'

export type CodeJobsProps = {
  teamId: string
  task: AgentConversation
  project: string
  computer: string
  active: boolean
  canIsolate: boolean
  open: (sessionId: string) => void
  watches?: () => void
}
const local = (time: string) =>
  new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const deliveryLabel = (job: AgentTrigger) => {
  const delivery = job.projectDelivery

  if (!delivery) return job.enabled ? t('Scheduled') : job.onceAt ? t('Cancelled') : t('Paused')

  return {
    waiting: t('Waiting for usage reset'),
    blocked: t('Blocked'),
    failed: t('Failed'),
    completed: t('Completed'),
    started: t('Running'),
    queued: t('Queued'),
    preparing: t('Preparing'),
  }[delivery.state]
}

export function CodeJobs(props: CodeJobsProps) {
  const { teamId, task, project, computer, active, open, watches } = props
  const { sessionId } = task
  const client = useQueryClient()
  const queryKey = queryKeys.routineList(teamId, sessionId)
  const list = useQuery({
    queryKey,
    queryFn: () => api.agentListTriggers(teamId, sessionId),
    enabled: active,
    retry: false,
    refetchInterval: active ? 5000 : false,
  })
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState<string>()
  const [deleting, setDeleting] = useState<AgentTrigger>()
  const [expanded, setExpanded] = useState<string>()
  const [retry, setRetry] = useState(() => new Map<string, string>())
  const refresh = () => client.invalidateQueries({ queryKey })
  const change = async (id: string, work: () => Promise<unknown>) => {
    if (pending) return
    setPending(id)
    try {
      await work()
      await refresh()
    } catch (error) {
      toast.apiError(t('Could not update this job'), error)
    } finally {
      setPending(undefined)
    }
  }
  const run = (job: AgentTrigger) =>
    change(job.id, async () => {
      const requestId = retry.get(job.id) ?? crypto.randomUUID()

      setRetry((previous) => new Map(previous).set(job.id, requestId))
      await request(withQuery('/agent/triggers/' + job.id + '/test-fire', { teamId }), 'POST', {
        requestId,
      })
      setRetry((previous) => {
        const copy = new Map(previous)

        copy.delete(job.id)

        return copy
      })
    })
  const copy = (id: string, kind: 'webhookUrl' | 'webhookSecret') =>
    change(id, async () => {
      const current = await api.agentGetTrigger(id, teamId)
      const value = current[kind]

      if (!value) throw new Error(t('This webhook is unavailable.'))
      await navigator.clipboard.writeText(value)
      toast.success(kind === 'webhookSecret' ? t('Secret copied') : t('URL copied'))
    })

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 text-xs">
      <div className="flex flex-wrap items-center gap-1">
        <CalendarClock className="size-4" />
        <strong className="mr-auto text-sm text-main">{t('Jobs')}</strong>
        <IconButton
          label={t('Refresh jobs')}
          icon={<RotateCw />}
          size="sm"
          onClick={() => void refresh()}
        />
        {task.isOwner && !creating && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" />
            {t('New routine')}
          </Button>
        )}
      </div>
      <p className="break-words text-tertiary">
        {[project, computer, task.runtimeLabel || task.agentRuntime].filter(Boolean).join(' · ')}
      </p>
      {creating && (
        <JobForm
          {...props}
          close={() => setCreating(false)}
          created={() => {
            setCreating(false)
            void refresh()
          }}
        />
      )}
      {watches && (
        <button className="justify-self-start text-secondary hover:underline" onClick={watches}>
          {t('Manage PR and issue watches')} ↗
        </button>
      )}
      {list.isError ? (
        <p role="alert">{t('Jobs are unavailable. Check your connection and retry.')}</p>
      ) : !list.data ? (
        <p role="status">{t('Loading jobs…')}</p>
      ) : list.data.length === 0 && !creating ? (
        <p className="py-5 text-center text-tertiary">{t('No scheduled work for this Task.')}</p>
      ) : null}
      {list.data?.map((job) => {
        const delivery = job.projectDelivery
        const expandedJob = expanded === job.id
        const ended = !!job.onceAt && !job.enabled && Date.parse(job.onceAt) <= list.dataUpdatedAt
        const blocked = delivery?.state === 'blocked' || delivery?.state === 'failed'

        return (
          <section key={job.id} className="grid gap-2 border-t border-line-control pt-3">
            <button
              type="button"
              className="flex items-start justify-between gap-2 text-left"
              aria-expanded={expandedJob}
              onClick={() => setExpanded(expandedJob ? undefined : job.id)}
            >
              <span className="min-w-0 break-words font-medium text-main">{job.name}</span>
              <span className={blocked ? 'shrink-0 text-status-warning' : 'shrink-0 text-tertiary'}>
                {!job.onceAt && !job.enabled ? t('Paused') : deliveryLabel(job)}
              </span>
            </button>
            <div className="text-tertiary">
              {job.onceAt ? local(job.onceAt) : (job.scheduleDescription ?? job.triggerType)}
              {job.projectPolicy?.target === 'new-worktree' && ' · ' + t('New worktree')}
            </div>
            {job.enabled && (delivery?.resetAt || (!job.onceAt && job.nextRunAt)) && (
              <p>
                {t('Next run')} · {local(delivery?.resetAt ?? job.nextRunAt!)}
              </p>
            )}
            {(delivery?.reason || job.executionAuthorizationError || job.missedRunAt) && (
              <p role="status">
                {delivery?.reason ?? job.executionAuthorizationError ?? t('Missed run')}
              </p>
            )}
            {delivery?.sessionId && delivery.sessionId !== sessionId && (
              <button
                className="justify-self-start hover:underline"
                onClick={() => open(delivery.sessionId!)}
              >
                {t('Open result')} ↗
              </button>
            )}
            {expandedJob && (
              <>
                <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-state-hover p-2">
                  {job.messageTemplate}
                </p>
                {job.lastRunAt && (
                  <p>
                    {t('Last run')} · {local(job.lastRunAt)}
                  </p>
                )}
                <JobUsage teamId={teamId} id={job.id} />
                {job.triggerType === 'webhook' && job.canManage && (
                  <>
                    <span className="text-tertiary">
                      {t('Send X-Webhook-Secret and a unique Idempotency-Key per event.')}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!!pending}
                        onClick={() => void copy(job.id, 'webhookUrl')}
                      >
                        {t('Copy URL')}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!!pending}
                        onClick={() => void copy(job.id, 'webhookSecret')}
                      >
                        {t('Copy secret')}
                      </Button>
                    </div>
                  </>
                )}
                {job.canManage && (
                  <div className="flex flex-wrap gap-1">
                    {job.enabled && !job.onceAt && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={
                          !!pending || delivery?.state === 'started' || delivery?.state === 'queued'
                        }
                        onClick={() => void run(job)}
                      >
                        {retry.has(job.id) ? t('Retry request') : t('Run now')}
                      </Button>
                    )}
                    {!ended && (!job.onceAt || job.enabled) && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!!pending}
                        onClick={() =>
                          void change(job.id, () =>
                            api.agentUpdateTrigger(job.id, { enabled: !job.enabled }, teamId),
                          )
                        }
                      >
                        {job.enabled ? (job.onceAt ? t('Cancel run') : t('Pause')) : t('Resume')}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!!pending}
                      onClick={() => setDeleting(job)}
                    >
                      {t('Delete')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        )
      })}
      {deleting && (
        <AppAlertDialog
          open
          title={t('Delete this routine?')}
          description={t(
            'Upcoming runs will be cancelled. A running turn must be stopped in its Task.',
          )}
          confirmLabel={t('Delete')}
          onClose={() => setDeleting(undefined)}
          onConfirm={() => change(deleting.id, () => api.agentDeleteTrigger(deleting.id, teamId))}
        />
      )}
    </div>
  )
}

function JobUsage({ teamId, id }: { teamId: string; id: string }) {
  const totals = useQuery({
    queryKey: [...queryKeys.team(teamId), 'job-usage', id],
    retry: false,
    queryFn: () =>
      request<{ totals: { turns: number; totalTokens: number; costUsd?: number } }>(
        withQuery('/agent/triggers/' + id + '/usage', { teamId }),
      ),
  }).data?.totals

  return (
    <p className="text-tertiary">
      {t('Last 7 days')} ·{' '}
      {totals?.turns
        ? totals.totalTokens.toLocaleString() + ' ' + t('tokens reported')
        : t('Usage unknown')}
      {' · '}
      {totals?.costUsd !== undefined
        ? t('Estimated cost') + ' $' + totals.costUsd.toFixed(4)
        : t('Cost unknown')}
    </p>
  )
}
