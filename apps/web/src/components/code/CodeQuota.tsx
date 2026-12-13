import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../../api'
import { request } from '../../workspace-request'
import { queryKeys } from '../../lib/query/keys'
import { Button } from '../ui/button'
import { AppAlertDialog } from '../ui/alert-dialog'
import { toast } from '../ui/toast'
import type { AgentConversation, AgentTrigger } from '../../api'
import { useRuntimeQuotas } from '../../hooks/useRuntimeQuotas'
import { t } from '../../i18n'

const section = 'grid min-w-0 grid-cols-1 gap-2 border-t border-line-control py-3'
const heading = 'font-medium text-[13px] text-main'

export function CodeQuota({
  active,
  teamId,
  runtimeId,
  task,
}: {
  task: AgentConversation
  active: boolean
  teamId: string
  runtimeId: string
}) {
  const quotas = useRuntimeQuotas(active && runtimeId ? teamId : undefined)
  const quota = runtimeId ? quotas.get(runtimeId) : undefined

  const exhausted = quota?.windows.filter((window) => window.usedPercent >= 100) ?? []
  const resetAt = Math.max(...exhausted.map((window) => Date.parse(window.resetsAt ?? '')))

  return (
    <section className={section}>
      <h3 className={heading}>
        {t('Usage limits')}
        {quota?.plan ? ' · ' + quota.plan : ''}
      </h3>
      {quota?.available && quota.windows.length ? (
        <>
          {quota.windows.map((window) => (
            <div key={window.id}>
              <div className="flex justify-between">
                <span>{window.label}</span>
                <span>{t('{percent}% used', { percent: window.usedPercent })}</span>
              </div>
              <progress
                max={100}
                value={window.usedPercent}
                aria-label={window.label}
                className="w-full"
              />
              <p>
                {window.resetsAt
                  ? t('Resets {time}', { time: new Date(window.resetsAt).toLocaleString() })
                  : t('Reset time unknown')}
              </p>
            </div>
          ))}
          {exhausted.length > 0 &&
            active &&
            task.workspace?.workspaceId &&
            !task.readOnly &&
            !task.archivedAt &&
            (Number.isFinite(resetAt) && resetAt > Date.parse(quota.fetchedAt) ? (
              <ContinueAtReset
                key={task.sessionId + String(resetAt)}
                teamId={teamId}
                task={task}
                runtimeId={runtimeId}
                at={new Date(resetAt).toISOString()}
              />
            ) : (
              <p>{t('Refresh usage when a reset time is available.')}</p>
            ))}
          <span className="text-tertiary">
            {t('Last checked')} · {new Date(quota.fetchedAt).toLocaleString()}
          </span>
        </>
      ) : (
        <p>{t('No limit information is available for this connection.')}</p>
      )}
    </section>
  )
}

function ContinueAtReset({
  teamId,
  task,
  runtimeId,
  at,
}: {
  teamId: string
  task: AgentConversation
  runtimeId: string
  at: string
}) {
  const client = useQueryClient()
  const [confirm, setConfirm] = useState(false)
  const queryKey = queryKeys.routineList(teamId, task.sessionId)
  const jobs = useQuery({
    queryKey,
    queryFn: () => api.agentListTriggers(teamId, task.sessionId),
    retry: false,
    refetchInterval: 10000,
  })
  const existing = jobs.data?.find((job) => job.projectPolicy?.continueAtReset && job.onceAt === at)
  const when = new Date(at).toLocaleString()
  const refresh = () => client.invalidateQueries({ queryKey })
  const schedule = async () => {
    const result = await request<AgentTrigger>('/agent/triggers', 'POST', {
      teamId,
      targetSessionId: task.sessionId,
      name: t('Continue after usage reset'),
      triggerType: 'cron',
      onceAt: at,
      messageTemplate:
        'Continue the previous request. Check what is already complete and avoid repeating any action with an uncertain outcome.',
      projectPolicy: {
        target: 'current',
        projectId: task.workspace?.projectId,
        workspaceId: task.workspace?.workspaceId,
        continueAtReset: { runtimeId, messageCount: task.messageCount },
      },
    })

    await refresh()
    if (result.enabled) toast.success(t('Continuation scheduled. Manage it in Jobs.'))
  }

  if (jobs.isError)
    return (
      <Button size="sm" variant="secondary" onClick={() => void jobs.refetch()}>
        {t('Retry loading jobs')}
      </Button>
    )
  if (existing)
    return (
      <p role="status">
        {existing.enabled
          ? t('Scheduled for {time}. Cancel in Jobs.', { time: when })
          : t('This continuation has ended. See Jobs for details.')}
      </p>
    )

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={jobs.isPending || !!task.activeRun}
        onClick={() => setConfirm(true)}
      >
        {t('Continue at reset')}
      </Button>
      <AppAlertDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={schedule}
        title={t('Continue this Task once?')}
        description={t(
          'At {time}, ask the same runtime to continue the previous request on this checkout. Usage may incur charges. A new message, Stop, or cancellation in Jobs prevents this continuation.',
          { time: when },
        )}
        confirmLabel={t('Schedule once')}
      />
    </>
  )
}
