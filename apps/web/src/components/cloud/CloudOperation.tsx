import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef } from 'react'

import { useCloud, useCloudAction } from '../../api/cloud'
import { operationLive } from '../../api/cloud-operation'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { Button } from '../ui/button'

import { SupportCode } from './CloudHistory'
import { dateTime, sourceName } from './format'
import {
  operationLabel,
  operationReason,
  sessionOperations,
  setupDeadline,
  takingLong,
} from './operations'

import type { CloudSummary } from '../../api/cloud'
import type { CloudOperation } from '../../api/cloud-operation'

type RowProps = { teamId: string; operation: CloudOperation; asOf: string }

function NotifyWhenReady({ teamId, operation, asOf }: RowProps) {
  const notify = useCloudAction(teamId)
  const deadline = setupDeadline(operation, asOf)

  if (!takingLong(operation, asOf)) return null

  return (
    <div className="space-y-1 text-secondary">
      {deadline && (
        <p>
          {t('If it isn’t ready by {date}, this request will stop.', { date: dateTime(deadline) })}
        </p>
      )}
      {operation.notify ? (
        <p role="status">{t('We’ll notify you when it’s ready.')}</p>
      ) : (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={notify.isPending}
          onClick={() =>
            notify.mutate({
              action: `operations/${encodeURIComponent(operation.id)}/notify`,
              body: {},
            })
          }
        >
          {notify.isPending ? t('Saving…') : t('Notify me when ready')}
        </Button>
      )}
      {notify.isError && <p role="alert">{t('Could not turn on this notification. Try again.')}</p>}
    </div>
  )
}

export function OperationRow({
  teamId,
  operation,
  asOf,
  showSource,
}: RowProps & { showSource?: boolean }) {
  const cancel = useCloudAction(teamId)
  const row = useRef<HTMLDivElement>(null)
  const label = useId()
  const reason = operationReason(operation)
  const stop = operation.state === 'running' ? t('Stop') : t('Cancel request')

  return (
    <div
      ref={row}
      tabIndex={-1}
      className="space-y-1 rounded-xl bg-surface-sunken px-3 py-2.5 text-[13px] leading-5 text-main outline-none"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-[200px]">
          <p id={label} role="status">
            {operationLabel(operation)}
          </p>
          {reason && <p className="text-secondary">{reason}</p>}
        </div>
        {operation.canCancel && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-describedby={label}
            focusableWhenDisabled
            disabled={cancel.isPending}
            onClick={() =>
              cancel.mutate(
                { action: `operations/${encodeURIComponent(operation.id)}/cancel`, body: {} },
                // The button leaves with the request; keep the keyboard's place.
                { onSuccess: () => row.current?.focus({ preventScroll: true }) },
              )
            }
          >
            {cancel.isPending ? t('Stopping…') : stop}
          </Button>
        )}
      </div>
      {cancel.isError && (
        <p role="alert">
          {t('Could not confirm the cancellation. Check the status and try again.')}
        </p>
      )}
      <NotifyWhenReady teamId={teamId} operation={operation} asOf={asOf} />
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-secondary">
        {showSource && (
          <span>
            {sourceName(operation.source === 'manual' ? 'computer' : operation.source)} ·{' '}
            {dateTime(operation.createdAt)}
          </span>
        )}
        <SupportCode value={operation.ref} />
      </div>
    </div>
  )
}

/** Only the requests made from this conversation; other work stays in Plan & usage. */
export function SessionOperations({
  teamId,
  chatId,
  taskId = chatId,
}: {
  teamId?: string
  chatId?: string
  taskId?: string
}) {
  const { data } = useCloud(chatId || taskId ? teamId : undefined)
  const operations = sessionOperations(data?.operations, { chatId, taskId })

  const client = useQueryClient()
  const signature = operations.map((row) => `${row.id}/${row.state}`).join(',')
  const previous = useRef('')

  useEffect(() => {
    if (!teamId || signature === previous.current) return
    previous.current = signature
    if (chatId) {
      void client.invalidateQueries({ queryKey: queryKeys.channel(teamId, chatId) })
      void client.invalidateQueries({ queryKey: queryKeys.proactive(teamId) })
    }
    if (taskId) window.dispatchEvent(new CustomEvent('ngertiin:queue-change', { detail: taskId }))
    void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
  }, [chatId, client, signature, teamId, taskId])
  if (!teamId || !data || !operations.length) return null

  if (chatId) {
    const failed = operations.find((row) => row.state === 'failed')

    return failed ? (
      <p role="alert" className="mb-2 text-[13px] text-secondary">
        {operationReason(failed, false) ?? operationLabel(failed)}
      </p>
    ) : null
  }

  return (
    <div className="mb-2 max-h-[30dvh] space-y-2 overflow-y-auto scrollbar-thin">
      {operations.map((operation) => (
        <OperationRow key={operation.id} teamId={teamId} operation={operation} asOf={data.asOf} />
      ))}
    </div>
  )
}

export function PlanOperations({ teamId, summary }: { teamId: string; summary: CloudSummary }) {
  const recent = summary.operations ?? []
  const active = recent.filter(operationLive)
  const operations = active.length
    ? active
    : recent.filter(({ state }) => state === 'failed' || state === 'canceled')

  if (!operations.length) return null

  return (
    <section className="space-y-2">
      <h2 className="text-[13px] font-medium">
        {active.length ? t('Current requests') : t('Recent requests')}
      </h2>
      {operations.map((operation) => (
        <OperationRow
          key={operation.id}
          teamId={teamId}
          operation={operation}
          asOf={summary.asOf}
          showSource
        />
      ))}
    </section>
  )
}
