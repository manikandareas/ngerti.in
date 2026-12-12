import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { request, withQuery } from '../../workspace-request'
import { toast } from '../ui/toast'

import { showBotQuestion } from './showBotQuestion'

type Item = {
  index: number
  name: string
  discuss: boolean
  goalRevision?: number
  watch?: boolean
  confirm?: boolean
  feedback?: boolean
  questionId?: string
}

export function BriefingActions({
  channelId,
  messageId,
  teamId,
  onOpenSession,
  onOpenLink,
}: {
  channelId: string
  messageId: string
  teamId: string
  onOpenSession: (sessionId: string) => void
  onOpenLink?: (href: string) => boolean
}) {
  const path = withQuery(
    `/agent/proactive/messages/${encodeURIComponent(channelId)}/${encodeURIComponent(messageId)}`,
    { teamId },
  )
  const client = useQueryClient()
  const queryKey = queryKeys.briefing(teamId, channelId, messageId)
  const { data, refetch } = useQuery({
    queryKey,
    queryFn: () => request<{ items: Item[] }>(path),
    retry: false,
    staleTime: 30_000,
  })
  const [busy, setBusy] = useState(false)

  async function act(item: Item, action: 'open' | 'stop' | 'confirm' | 'remove' | 'not_urgent') {
    if (busy) return
    setBusy(true)
    try {
      const result = await request<{ sessionId?: string; questionId?: string }>(path, 'POST', {
        action,
        index: item.index,
        ...(action === 'stop' ? { revision: item.goalRevision } : {}),
      })

      if (result.questionId) showBotQuestion(null, teamId, result.questionId, onOpenLink)
      else if (result.sessionId) onOpenSession(result.sessionId)
      else {
        if (action === 'confirm' || action === 'remove') {
          void client.invalidateQueries({ queryKey: queryKeys.watches(teamId) })
          toast.success(action === 'confirm' ? t('Night alerts confirmed') : t('Watch removed'))
        }
        await refetch()
        void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
        if (action === 'not_urgent') {
          void client.invalidateQueries({ queryKey: queryKeys.routines(teamId) })
          toast.success(t('Feedback saved'))
        }
      }
    } catch (error) {
      toast.apiError(t('This update is no longer available.'), error)
      void refetch()
    } finally {
      setBusy(false)
    }
  }
  const actions = data?.items.filter(
    (item) => item.discuss || item.questionId || item.watch || item.goalRevision || item.feedback,
  )

  if (!data || !actions?.length) return null
  const button =
    'rounded-md border border-line-subtle bg-surface px-2 py-1 text-xs text-secondary hover:bg-state-hover hover:text-main disabled:opacity-60'

  return (
    <div className="mt-1 flex flex-col gap-1.5">
      {actions.map((item) => (
        <div key={item.index} className="flex flex-wrap items-center gap-1.5">
          {data.items.length > 1 && (
            <span className="text-xs tabular-nums text-tertiary">{item.index + 1}.</span>
          )}
          {(item.discuss || item.questionId) && (
            <button className={button} disabled={busy} onClick={() => void act(item, 'open')}>
              {item.questionId ? t('Open question') : t('Discuss with {name}', { name: item.name })}
            </button>
          )}
          {item.goalRevision && (
            <button className={button} disabled={busy} onClick={() => void act(item, 'stop')}>
              {t('Stop Goal')}
            </button>
          )}
          {item.confirm && (
            <button className={button} disabled={busy} onClick={() => void act(item, 'confirm')}>
              {t('Confirm Watch')}
            </button>
          )}
          {item.watch && (
            <button className={button} disabled={busy} onClick={() => void act(item, 'remove')}>
              {t('Remove Watch')}
            </button>
          )}
          {item.feedback && (
            <button className={button} disabled={busy} onClick={() => void act(item, 'not_urgent')}>
              {t('Not urgent')}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
