import { useState } from 'react'
import { request, withQuery } from '../../../workspace-request'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { toast } from '../../ui/toast'
import type { Tab } from './model'
import { Ban, CornerDownRight, Hourglass, ListPlus, LoaderCircle, X } from 'lucide-react'

import { t } from '../../../i18n'

import { fileNameFromPath } from './textUtils'

import type { QueuedMessage } from './model'

// This person's messages waiting in the session queue, in the order they run.
// Rendered between the conversation and the composer so the user can see what
// runs next and take back anything they no longer want.
export function QueuedStrip({
  control,
  sessionId,
  teamId,
  items,
  onRemove,
  onSteer,
  canSteer = false,
  approval,
}: {
  control?: Tab['queueControl']
  sessionId?: string
  teamId?: string
  items: QueuedMessage[]
  onRemove: (queuedId: string) => void
  onSteer: (queuedId: string) => void
  canSteer?: boolean
  /** On a teammate's computer shared at "Ask me first": these wait for its owner, or were
   *  declined; or they wait for someone this person asked to sign the agent in. Said here,
   *  not in the banner above the composer, which would cover them. */
  approval?: { status: 'pending' | 'denied'; text: string } | null
}) {
  const [edit, setEdit] = useState<{ id: string; text: string; revision: number }>()
  const [review, setReview] = useState<Tab['queueControl']>()
  const [pending, setPending] = useState(false)

  if (items.length === 0 && !control?.held) return null
  const change = async (action: string, id?: string) => {
    if (!control || !sessionId || pending) return
    setPending(true)
    try {
      await request(
        withQuery('/agent/conversations/' + encodeURIComponent(sessionId) + '/queue/control', {
          teamId,
        }),
        'POST',
        {
          action,
          revision:
            action === 'review'
              ? review?.revision
              : action === 'edit'
                ? edit?.revision
                : control.revision,
          id,
          text: action === 'edit' ? edit?.text : undefined,
        },
      )
      setEdit(undefined)
      setReview(undefined)
    } catch (error) {
      toast.apiError(t('Could not update queue'), error)
    } finally {
      setPending(false)
      window.dispatchEvent(new CustomEvent('ngertiin:queue-change', { detail: sessionId }))
    }
  }

  return (
    <div className="tt tt-queue flex flex-col gap-2 px-3 pt-2 pb-5">
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-tertiary">
        {control?.held ? t('Queue paused') : t('Up next')} · {items.length}
        {control?.held &&
          (control.reason === 'delivery_unknown' ? (
            <span role="alert">
              {' '}
              {t('Delivery unconfirmed')}
              {control.canResume && !!control.uncertain?.length && (
                <button
                  type="button"
                  className="ml-2 rounded-md bg-state-selected px-2 py-1 text-xs text-primary"
                  disabled={pending || control.settling}
                  onClick={() => setReview(control)}
                >
                  {control.settling ? t('Waiting for a response…') : t('Review delivery')}
                </button>
              )}
            </span>
          ) : (
            control.canResume && (
              <button
                type="button"
                className="ml-3 rounded-md bg-state-selected px-2 py-1 text-xs text-primary"
                disabled={pending || control.settling}
                onClick={() => void change('resume')}
              >
                {control.settling ? t('Stopping…') : t('Resume')}
              </button>
            )
          ))}
      </div>
      {review && (
        <AppAlertDialog
          open
          title={t('Review delivery')}
          confirmLabel={t('Set aside')}
          onClose={() => setReview(undefined)}
          description={
            <div className="grid gap-2">
              <p>
                {t(
                  'Check the conversation and any changes first. These messages may already have been delivered.',
                )}
              </p>
              <ul className="max-h-48 overflow-auto rounded-md bg-surface p-2 text-left text-sm">
                {review.uncertain?.map((row) => (
                  <li key={row.id} className="whitespace-pre-wrap break-words">
                    {row.text || t('Attachment')}
                  </li>
                ))}
              </ul>
              <p>
                {t(
                  'Set these messages aside without sending them again. The remaining queue stays paused until you resume.',
                )}
              </p>
            </div>
          }
          onConfirm={() => change('review')}
        />
      )}
      {approval && (
        <div role="status" className="flex min-w-0 items-start gap-1.5 text-[12px] text-secondary">
          {approval.status === 'pending' ? (
            <Hourglass
              aria-hidden
              className="mt-px h-3.5 w-3.5 shrink-0 text-warning"
              strokeWidth={2}
            />
          ) : (
            <Ban aria-hidden className="mt-px h-3.5 w-3.5 shrink-0 text-error" strokeWidth={2} />
          )}
          <span className="min-w-0">{approval.text}</span>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        {items.map((item, index) => {
          const label =
            item.text.trim() || item.filePaths.map(fileNameFromPath).join(', ') || t('Attachment')

          return (
            <div
              key={item.id}
              className="group flex items-center gap-2 rounded-md px-2.5 py-1.5 hover:bg-state-hover"
              title={label}
            >
              <ListPlus className="h-3.5 w-3.5 flex-shrink-0 text-tertiary" strokeWidth={2} />
              <span className="flex-shrink-0 text-[11px] tabular-nums text-tertiary">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                {edit?.id === item.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      void change('edit', item.id)
                    }}
                    className="flex gap-2 text-xs"
                  >
                    <input
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault()
                          e.stopPropagation()
                          setEdit(undefined)
                          e.currentTarget
                            .closest('[data-chat-composer]')
                            ?.querySelector<HTMLElement>('[contenteditable=true]')
                            ?.focus()
                        }
                      }}
                      aria-label={t('Edit queued message')}
                      className="min-w-0 flex-1 rounded border border-line-control bg-surface px-1"
                      value={edit.text}
                      onChange={(e) => setEdit({ ...edit, text: e.target.value })}
                    />
                    <button disabled={pending}>{t('Save')}</button>
                    <button type="button" onClick={() => setEdit(undefined)}>
                      {t('Cancel')}
                    </button>
                  </form>
                ) : (
                  <div className="truncate text-[12.5px] text-secondary">{label}</div>
                )}
                <div className="flex flex-wrap gap-x-2 text-[11px] text-tertiary">
                  <span>
                    {control?.held
                      ? t('Paused')
                      : approval?.status === 'pending'
                        ? t('Waiting')
                        : t('Runs after the turn ahead')}
                  </span>
                  {item.filePaths.length > 0 && (
                    <span>
                      {item.filePaths.length > 1
                        ? t('{n} files', { n: item.filePaths.length })
                        : t('1 file')}
                    </span>
                  )}
                </div>
              </div>
              {control && control.reason !== 'delivery_unknown' && (
                <div className="flex gap-2 text-xs text-secondary">
                  {!item.filePaths.length && (
                    <button
                      data-edit-queue
                      disabled={pending}
                      type="button"
                      onClick={() =>
                        setEdit({ id: item.id, text: item.text, revision: control.revision })
                      }
                    >
                      {t('Edit')}
                    </button>
                  )}
                  {index > 0 && (
                    <button
                      type="button"
                      aria-label={t('Move up')}
                      disabled={pending}
                      onClick={() => void change('up', item.id)}
                    >
                      ↑
                    </button>
                  )}
                  {index < items.length - 1 && (
                    <button
                      type="button"
                      aria-label={t('Move down')}
                      disabled={pending}
                      onClick={() => void change('down', item.id)}
                    >
                      ↓
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => onSteer(item.id)}
                disabled={control?.held || item.steering || !canSteer}
                className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded text-tertiary transition-colors enabled:hover:bg-state-hover enabled:hover:text-main disabled:opacity-40"
                title={t('Send into the running turn')}
                aria-label={t('Send into the running turn')}
              >
                {item.steering ? (
                  <LoaderCircle className="h-3 w-3 animate-spin" strokeWidth={2.2} />
                ) : (
                  <CornerDownRight className="h-3 w-3" strokeWidth={2.2} />
                )}
              </button>
              <button
                type="button"
                disabled={control?.reason === 'delivery_unknown'}
                onClick={() => onRemove(item.id)}
                className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded text-tertiary transition-colors hover:bg-state-hover hover:text-main"
                title={t('Take back')}
                aria-label={t('Take back')}
              >
                <X className="h-3 w-3" strokeWidth={2.2} />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
