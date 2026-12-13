import { Dialog } from '@base-ui/react/dialog'
import { useEffect, useState } from 'react'

import { api } from '../../../api'
import { t } from '../../../i18n'

import type { AgentConversationMessagesPage, AgentPersistedMessage } from '../../../api'
import type { ReactNode } from 'react'

/** Older pages are read-only and retain only one page; the live transcript is never replaced. */
export function HistoryPages({
  sessionId,
  teamId,
  before,
  onClose,
  children,
}: {
  sessionId: string
  teamId?: string
  before: number
  onClose: () => void
  children: (messages: AgentPersistedMessage[]) => ReactNode
}) {
  const [cursors, setCursors] = useState([before])
  const [page, setPage] = useState<AgentConversationMessagesPage | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const cursor = cursors.at(-1)!

  useEffect(() => {
    let cancelled = false

    void api
      .agentGetConversationMessages(sessionId, { before: cursor, limit: 30, window: 1 }, teamId)
      .then((result) => {
        if (!cancelled) setPage(result)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })

    return () => {
      cancelled = true
    }
  }, [cursor, attempt, sessionId, teamId])

  const move = (next: number[]) => {
    setPage(null)
    setFailed(false)
    setCursors(next)
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[1000] bg-black/40" />
        <Dialog.Popup className="fixed inset-4 z-[1001] mx-auto flex max-w-3xl flex-col overflow-hidden rounded-xl border border-line-control bg-main shadow-xl outline-none sm:inset-10">
          <div className="flex items-center justify-between gap-3 border-b border-line-control px-4 py-3">
            <Dialog.Title className="text-sm font-medium">{t('Earlier messages')}</Dialog.Title>
            <Dialog.Close className="rounded-md px-2 py-1 text-sm text-secondary hover:bg-state-hover">
              {t('Close')}
            </Dialog.Close>
          </div>
          <div key={cursor} className="min-h-0 flex-1 overflow-auto selectable p-4">
            {page ? (
              children(page.messages)
            ) : failed ? (
              <button
                className="text-sm text-secondary"
                onClick={() => {
                  setFailed(false)
                  setAttempt((n) => n + 1)
                }}
              >
                {t('Retry')}
              </button>
            ) : (
              <div className="text-center text-sm text-secondary">
                {t('Loading earlier messages…')}
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-line-control p-3 text-sm">
            <button
              className="disabled:opacity-40"
              disabled={!page || page.firstIndex <= 0 || !page.messages.length}
              onClick={() => page && move([...cursors, page.firstIndex])}
            >
              {t('Older')}
            </button>
            <button
              className="disabled:opacity-40"
              disabled={!page || cursors.length <= 1}
              onClick={() => move(cursors.slice(0, -1))}
            >
              {t('Newer')}
            </button>
            <button onClick={onClose}>{t('Back to latest')}</button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
