import { Dialog } from '@base-ui/react/dialog'
import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { api } from '../api'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { request, withQuery } from '../workspace-request'

import type { FormEvent } from 'react'

const columns = [
  ['ready', t('Ready')],
  ['waiting', t('Waiting')],
  ['running', t('Running')],
  ['review', t('Review')],
  ['blocked', t('Blocked')],
  ['done', t('Done')],
] as const

type Card = {
  id: string
  revision: number
  title: string
  state: (typeof columns)[number][0]
  assignee_name: string
  reviewer_name: string | null
  start_requested: boolean
  run_status: 'queued' | 'running' | 'cancel_requested' | 'unknown' | null
  dependency_ids: string[]
  required_artifact_name: string | null
  claimed_at: string | null
  blocker: string | null
  submission: { summary: string } | null
  review_feedback: string | null
  review_decision: { decision: 'approve' | 'request_changes'; findings: string } | null
  work_session_id: string | null
  review_session_id: string | null
  artifacts: { sessionId: string; groupId: string; fileId: string; name: string }[]
}
type Board = { cards: Card[]; bots: { id: string; name: string }[] }

export function BoardView({
  teamId,
  currentUserId,
  onOpenConversation,
}: {
  teamId: string
  currentUserId: string | undefined
  onOpenConversation: (id: string) => void
}) {
  const [dialog, setDialog] = useState<{ createId: string } | Card | null>(null)
  const [busy, setBusy] = useState(false)
  const mutation = useRef(false)
  const [error, setError] = useState('')
  const board = useQuery({
    queryKey: ['workspace-board', teamId, currentUserId],
    queryFn: () => request<Board>(withQuery('/agent/board', { teamId })),
    enabled: !!currentUserId,
    refetchInterval: (query) =>
      query.state.data?.cards.some((card) => card.start_requested) ? 2000 : false,
  })

  async function save(path: string, body: unknown) {
    if (mutation.current) return
    mutation.current = true
    setBusy(true)
    setError('')
    try {
      await request(withQuery(path, { teamId }), 'POST', body)
      setDialog(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the card.'))
    } finally {
      await board.refetch()
      mutation.current = false
      setBusy(false)
    }
  }

  async function download(file: Card['artifacts'][number]) {
    try {
      await api.fileTransferDownloadOne({ teamId, ...file, fileName: file.name })
    } catch (cause) {
      toast.apiError(t('Download failed'), cause)
    }
  }

  function change(card: Card, action: 'start' | 'stop' | 'resume', information?: string) {
    void save(`/agent/board/${card.id}/${action}`, {
      expected_revision: card.revision,
      information,
    })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dialog) return
    const fields = new FormData(event.currentTarget)
    if ('createId' in dialog) {
      const artifact = fields.get('artifact')
      void save('/agent/board', {
        id: dialog.createId,
        title: fields.get('title'),
        instruction: fields.get('instruction'),
        assignee_agent_id: fields.get('assignee'),
        reviewer_agent_id: fields.get('reviewer') || null,
        required_artifact_name: typeof artifact === 'string' ? artifact.trim() || null : null,
        dependency_ids: fields.getAll('dependency'),
      })
    } else {
      const information = fields.get('information')
      change(dialog, 'resume', typeof information === 'string' ? information : '')
    }
  }

  const cards = board.data?.cards ?? []
  const bots = board.data?.bots ?? []
  const creating = dialog && 'createId' in dialog
  const inputClass =
    'w-full rounded-md border border-line-control bg-surface px-2.5 py-1.5 text-main outline-none focus-visible:ring-1 focus-visible:ring-action-primary'
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-label={t('Board')}>
      <div className="flex items-center justify-between gap-3 py-3 pl-4 pr-[var(--dock-toggle-pad)]">
        <p className="text-xs text-tertiary" role="status">
          {board.isPending && t('Loading cards…')}
          {!board.isPending && !board.isError && !bots.length && t('Create a Bot to assign work.')}
        </p>
        <Button
          size="sm"
          disabled={!bots.length || busy}
          onClick={() => {
            setError('')
            setDialog({ createId: crypto.randomUUID() })
          }}
        >
          {t('New card')}
        </Button>
      </div>
      {board.isError && (
        <div className="flex items-center gap-2 px-4 text-sm" role="alert">
          {t('Could not load the board.')}
          <Button size="sm" variant="secondary" onClick={() => void board.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {error && !dialog && (
        <p role="alert" className="px-4 pb-3 text-sm text-error">
          {error}
        </p>
      )}
      {board.data && (
        <div className="min-h-0 flex-1 overflow-auto px-4 pb-4">
          <div className="grid min-w-[1210px] grid-cols-6 items-start gap-3">
            {columns.map(([state, label]) => (
              <section
                key={state}
                aria-label={label}
                className="min-w-0 rounded-lg border border-line-control bg-surface-raised p-2.5"
              >
                <h2 className="px-1 pb-2 text-xs font-semibold text-secondary">{label}</h2>
                <div className="grid gap-2">
                  {cards
                    .filter((card) => card.state === state)
                    .map((card) => (
                      <article
                        key={card.id}
                        aria-label={card.title}
                        className="grid gap-2 rounded-md border border-line-control bg-surface-sheet p-2.5 text-xs text-secondary"
                      >
                        <h3 className="break-words text-sm font-semibold text-main">
                          {card.title}
                        </h3>
                        <p className="break-words">{card.assignee_name}</p>
                        {card.reviewer_name && (
                          <p className="break-words">
                            {card.review_decision?.decision === 'approve' && state === 'done'
                              ? t('Approved by {name}', { name: card.reviewer_name })
                              : t('Reviewer: {name}', { name: card.reviewer_name })}
                          </p>
                        )}
                        {state === 'waiting' && card.dependency_ids.length > 0 && (
                          <p>
                            {card.dependency_ids
                              .map(
                                (id) =>
                                  cards.find((item) => item.id === id)?.title ??
                                  t('Unavailable card'),
                              )
                              .join(', ')}
                          </p>
                        )}
                        {(state === 'running' || state === 'review') && (
                          <p>
                            {card.run_status === 'cancel_requested'
                              ? t('Stopping…')
                              : card.claimed_at
                                ? t('Claimed')
                                : t('Awaiting claim')}
                          </p>
                        )}
                        {card.required_artifact_name && state !== 'done' && (
                          <p className="break-all">{card.required_artifact_name}</p>
                        )}
                        {card.blocker && <p className="break-words text-main">{card.blocker}</p>}
                        {card.review_feedback && (
                          <p className="break-words">{card.review_feedback}</p>
                        )}
                        {state === 'done' && (
                          <p className="break-words">{card.submission?.summary}</p>
                        )}
                        {card.artifacts.map((file) => (
                          <button
                            key={file.fileId}
                            type="button"
                            className="break-all text-left text-main underline"
                            onClick={() => void download(file)}
                          >
                            {file.name}
                          </button>
                        ))}
                        <div className="flex flex-wrap gap-1">
                          {(state === 'ready' ||
                            (state === 'waiting' && !card.start_requested)) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => change(card, 'start')}
                            >
                              {state === 'waiting' ? t('Start when ready') : t('Start')}
                            </Button>
                          )}
                          {card.start_requested && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busy || card.run_status === 'cancel_requested'}
                              onClick={() => change(card, 'stop')}
                            >
                              {t('Stop')}
                            </Button>
                          )}
                          {state === 'blocked' && card.run_status !== 'unknown' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => {
                                setError('')
                                setDialog(card)
                              }}
                            >
                              {t('Resume')}
                            </Button>
                          )}
                          {card.work_session_id && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                card.work_session_id && onOpenConversation(card.work_session_id)
                              }
                            >
                              {t('Task')}
                            </Button>
                          )}
                          {card.review_session_id && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                card.review_session_id && onOpenConversation(card.review_session_id)
                              }
                            >
                              {t('Review')}
                            </Button>
                          )}
                        </div>
                      </article>
                    ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
      <Dialog.Root
        open={!!dialog}
        onOpenChange={(open) => {
          if (!open && !busy) setDialog(null)
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-[1000] bg-black/40" />
          <Dialog.Popup className="fixed left-1/2 top-1/2 z-[1001] max-h-[calc(100vh-32px)] w-[460px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-line-control bg-surface-sheet p-5 text-main shadow-2xl">
            <Dialog.Title className="mb-3 text-sm font-semibold">
              {creating ? t('New card') : t('Resume card')}
            </Dialog.Title>
            <form className="grid gap-3 text-xs" onSubmit={submit}>
              {creating ? (
                <>
                  <label className="grid gap-1">
                    {t('Title')}
                    <input
                      name="title"
                      className={inputClass}
                      required
                      maxLength={120}
                      disabled={busy}
                    />
                  </label>
                  <label className="grid gap-1">
                    {t('Assignee')}
                    <select name="assignee" className={inputClass} required disabled={busy}>
                      <option value="">{t('Choose a Bot')}</option>
                      {bots.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1">
                    {t('Instructions')}
                    <textarea
                      name="instruction"
                      className={inputClass}
                      required
                      rows={3}
                      maxLength={12000}
                      disabled={busy}
                    />
                  </label>
                  <label className="grid gap-1">
                    {t('Reviewer (optional)')}
                    <select name="reviewer" className={inputClass} disabled={busy}>
                      <option value="">{t('None')}</option>
                      {bots.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1">
                    {t('Required filename (optional)')}
                    <input name="artifact" className={inputClass} maxLength={180} disabled={busy} />
                  </label>
                  {cards.length > 0 && (
                    <details>
                      <summary className="cursor-pointer">{t('Prerequisites (optional)')}</summary>
                      <div className="mt-2 grid max-h-32 gap-1 overflow-auto">
                        {cards.map((card) => (
                          <label key={card.id} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              name="dependency"
                              value={card.id}
                              disabled={busy}
                            />
                            {card.title}
                          </label>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              ) : (
                <>
                  {dialog && 'id' in dialog && (
                    <Dialog.Description className="text-secondary">
                      {dialog.blocker}
                    </Dialog.Description>
                  )}
                  <label className="grid gap-1">
                    {t('Additional information (optional)')}
                    <textarea
                      name="information"
                      className={inputClass}
                      rows={3}
                      maxLength={8000}
                      disabled={busy}
                    />
                  </label>
                </>
              )}
              {error && (
                <p role="alert" className="text-error">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Dialog.Close render={<Button size="sm" variant="ghost" disabled={busy} />}>
                  {t('Cancel')}
                </Dialog.Close>
                <Button size="sm" type="submit" disabled={busy}>
                  {creating ? t('Create card') : t('Resume card')}
                </Button>
              </div>
            </form>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
