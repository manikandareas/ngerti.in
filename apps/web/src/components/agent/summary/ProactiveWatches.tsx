import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { queryKeys } from '../../../lib/query/keys'
import { request, withQuery } from '../../../workspace-request'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'

type Watch = {
  id: string
  filter: { source: 'email' | 'card' | 'goal' | 'routine' | 'meeting' }
  reason: string
  severity: 'alert' | 'info'
  needsConfirmation: boolean
  expiresAt: string
}

type Monitoring =
  'active' | 'connecting' | 'elsewhere' | 'unassigned' | 'not_selected' | 'unavailable'
type WatchList = {
  watches: Watch[]
  capacity: { active: number; remaining: number; limit: number }
  monitoring?: { gmail?: Monitoring; calendar?: Monitoring }
}

function monitoringStatus(service: string, status?: Monitoring) {
  switch (status) {
    case 'active':
      return t('Monitoring {service}', { service })
    case 'connecting':
      return t('Setting up updates from {service}…', { service })
    case 'elsewhere':
      return t('Another Bot monitors {service}.', { service })
    case 'unassigned':
      return t('Finish Bot setup to monitor {service}.', { service })
    case 'not_selected':
      return t('Give this Bot access to {service} to monitor it.', { service })
    case 'unavailable':
      return t('Automatic updates from {service} are unavailable.', { service })
    case undefined:
      return null
  }
}

function sourceLabel(source: Watch['filter']['source']) {
  switch (source) {
    case 'email':
      return t('Email')
    case 'card':
      return t('Card')
    case 'goal':
      return t('Goal')
    case 'routine':
      return t('Routine')
    case 'meeting':
      return t('Meeting')
  }
}

function nightAlertLabel(watch: Watch) {
  if (watch.severity !== 'alert') return null

  return watch.needsConfirmation ? t('Night alert, needs confirmation') : t('Night alert')
}

/** What a proactive Bot watches; the owner confirms proposed night alerts or removes a watch. */
export function ProactiveWatches({
  teamId,
  triggerId,
  canManage,
  enabled,
  mail,
  checkedAt,
  saving,
  onMailChange,
}: {
  teamId: string
  triggerId: string
  canManage?: boolean
  enabled: boolean
  mail: boolean
  checkedAt?: string
  saving: boolean
  onMailChange: (enabled: boolean) => void
}) {
  const client = useQueryClient()
  const [busy, setBusy] = useState<string>()
  const base = `/agent/triggers/${triggerId}/proactive/watches`
  const { data, isError, refetch } = useQuery({
    queryKey: queryKeys.routineWatches(teamId, triggerId),
    queryFn: ({ signal }) =>
      request<WatchList>(withQuery(base, { teamId }), 'GET', undefined, 30_000, signal),
    enabled: Boolean(canManage),
    retry: false,
    refetchInterval: 30_000,
  })

  const previousCheck = useRef(checkedAt)

  useEffect(() => {
    if (!canManage || previousCheck.current === checkedAt) return
    previousCheck.current = checkedAt
    void refetch()
  }, [canManage, checkedAt, refetch])

  async function update(watch: Watch, action: 'confirm' | 'remove') {
    if (busy) return
    setBusy(watch.id)
    try {
      const confirm = action === 'confirm'

      await request(
        withQuery(`${base}/${watch.id}${confirm ? '/confirm' : ''}`, { teamId }),
        confirm ? 'POST' : 'DELETE',
        confirm ? {} : undefined,
      )
      void client.invalidateQueries({ queryKey: queryKeys.briefings(teamId) })
      toast.success(confirm ? t('Night alerts confirmed') : t('Watch removed'))
    } catch (err) {
      toast.apiError(t('Could not update this watch'), err)
    } finally {
      await refetch()
      setBusy(undefined)
    }
  }

  if (!canManage) return null
  const preference = (
    <label className="flex items-center gap-1.5">
      <input
        type="checkbox"
        checked={mail}
        disabled={saving}
        onChange={(event) => onMailChange(event.target.checked)}
      />
      {data?.monitoring?.gmail
        ? t('Watch new email')
        : t('Watch new email when Gmail is connected')}
    </label>
  )

  if (isError && !data)
    return (
      <div role="status">
        {preference}
        {t('Could not load Watches.')}{' '}
        <button type="button" className="underline" onClick={() => void refetch()}>
          {t('Retry')}
        </button>
      </div>
    )
  if (!data) return preference
  const { watches, monitoring, capacity } = data
  const gmail = enabled && mail && monitoringStatus('Gmail', monitoring?.gmail)
  const calendar =
    enabled &&
    monitoring?.calendar !== 'not_selected' &&
    monitoringStatus('Google Calendar', monitoring?.calendar)

  if (!watches.length && !gmail && !calendar) return preference

  return (
    <div className="mt-1 grid gap-1">
      {preference}
      {gmail && <p className="text-tertiary">{gmail}</p>}
      {calendar && <p className="text-tertiary">{calendar}</p>}
      {watches.length > 0 && (
        <p className="font-medium">
          {t('Watching')}{' '}
          <span className="text-tertiary tabular-nums">
            {capacity.active}/{capacity.limit}
          </span>
        </p>
      )}
      {capacity.remaining === 0 && (
        <p role="status" className="text-tertiary">
          {t('Remove a Watch to make room for another.')}
        </p>
      )}
      {watches.map((watch) => (
        <div
          key={watch.id}
          className="flex flex-wrap items-center gap-1.5 text-tertiary"
          aria-busy={busy === watch.id}
        >
          <span className="min-w-0 flex-[1_1_9rem] break-words">
            {watch.reason}
            <span className="block text-[11px]">
              {[
                sourceLabel(watch.filter.source),
                nightAlertLabel(watch),
                t('Until {time}', { time: new Date(watch.expiresAt).toLocaleDateString() }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          {watch.needsConfirmation && (
            <Button
              size="sm"
              variant="ghost"
              disabled={Boolean(busy)}
              onClick={() => void update(watch, 'confirm')}
            >
              {t('Confirm')}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={Boolean(busy)}
            onClick={() => void update(watch, 'remove')}
          >
            {t('Remove')}
          </Button>
        </div>
      ))}
    </div>
  )
}
