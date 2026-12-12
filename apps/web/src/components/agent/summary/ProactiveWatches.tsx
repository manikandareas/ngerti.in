import { useEffect, useState } from 'react'

import { t } from '../../../i18n'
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

/** What a proactive Bot watches; the owner confirms proposed night alerts or removes a watch. */
export function ProactiveWatches({
  teamId,
  triggerId,
  canManage,
}: {
  teamId: string
  triggerId: string
  canManage?: boolean
}) {
  const [watches, setWatches] = useState<Watch[]>([])
  const base = `/agent/triggers/${triggerId}/proactive/watches`

  useEffect(() => {
    if (!canManage) return
    let active = true

    request<{ watches: Watch[] }>(withQuery(base, { teamId }))
      .then((result) => active && setWatches(result.watches))
      .catch(() => {})

    return () => {
      active = false
    }
  }, [base, teamId, canManage])

  async function confirm(watch: Watch) {
    try {
      const updated = await request<Watch>(withQuery(`${base}/${watch.id}/confirm`, { teamId }), 'POST', {})

      setWatches((current) => current.map((row) => (row.id === watch.id ? updated : row)))
    } catch (err) {
      toast.apiError(t('Could not update this watch'), err)
    }
  }

  async function remove(watch: Watch) {
    try {
      await request(withQuery(`${base}/${watch.id}`, { teamId }), 'DELETE')
      setWatches((current) => current.filter((row) => row.id !== watch.id))
    } catch (err) {
      toast.apiError(t('Could not update this watch'), err)
    }
  }

  if (!watches.length) return null

  return (
    <div className="mt-1 grid gap-1">
      {t('Watching')}
      {watches.map((watch) => (
        <div key={watch.id} className="flex items-center gap-2 text-tertiary">
          <span className="min-w-0 flex-1 break-words">
            {watch.reason}
            <span className="block text-[11px]">
              {[
                sourceLabel(watch.filter.source),
                watch.severity === 'alert'
                  ? watch.needsConfirmation
                    ? t('Night alert, needs confirmation')
                    : t('Night alert')
                  : null,
                t('Until {time}', { time: new Date(watch.expiresAt).toLocaleDateString() }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          {watch.needsConfirmation && (
            <Button size="sm" variant="ghost" onClick={() => void confirm(watch)}>
              {t('Confirm')}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => void remove(watch)}>
            {t('Remove')}
          </Button>
        </div>
      ))}
    </div>
  )
}
