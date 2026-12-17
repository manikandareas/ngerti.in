import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { request, withQuery } from '../../workspace-request'
import { Button } from '../ui/button'
import { PX_ASK, PX_CHECK, PX_CLOCK, PX_ERROR, PX_STOP } from '../ui/chatGlyphs'
import { PixelIcon } from '../ui/PixelIcon'
import { toast } from '../ui/toast'

import { showBotQuestion } from './showBotQuestion'

const PX_OPEN = ['..#####', '.....##', '....#.#', '...#..#', '..#...#', '.#.....', '#......']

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
    'cb-key inline-flex min-h-7 max-w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-xs font-medium text-secondary enabled:hover:text-main'

  return (
    <div className="flex max-w-full flex-col gap-1.5">
      {actions.map((item) => (
        <div key={item.index} className="flex flex-wrap items-center gap-1.5">
          {data.items.length > 1 && (
            <span className="text-xs tabular-nums text-tertiary">{item.index + 1}.</span>
          )}
          {(item.discuss || item.questionId) && (
            <Button
              variant="plain"
              className={button}
              disabled={busy}
              onClick={() => void act(item, 'open')}
            >
              <PixelIcon
                rows={item.questionId ? PX_ASK : PX_OPEN}
                size={1.6}
                className="shrink-0 text-link"
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {item.questionId
                  ? t('Open question')
                  : t('Discuss with {name}', { name: item.name })}
              </span>
            </Button>
          )}
          {item.goalRevision && (
            <Button
              variant="plain"
              className={button}
              disabled={busy}
              onClick={() => void act(item, 'stop')}
            >
              <PixelIcon rows={PX_STOP} size={1.6} className="shrink-0" />
              {t('Stop Goal')}
            </Button>
          )}
          {item.confirm && (
            <Button
              variant="plain"
              className={button}
              disabled={busy}
              onClick={() => void act(item, 'confirm')}
            >
              <PixelIcon rows={PX_CHECK} size={1.6} className="shrink-0" />
              {t('Confirm Watch')}
            </Button>
          )}
          {item.watch && (
            <Button
              variant="plain"
              className={button}
              disabled={busy}
              onClick={() => void act(item, 'remove')}
            >
              <PixelIcon rows={PX_ERROR} size={1.6} className="shrink-0" />
              {t('Remove Watch')}
            </Button>
          )}
          {item.feedback && (
            <Button
              variant="plain"
              className={button}
              disabled={busy}
              onClick={() => void act(item, 'not_urgent')}
            >
              <PixelIcon rows={PX_CLOCK} size={1.6} className="shrink-0" />
              {t('Not urgent')}
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}
