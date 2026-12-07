import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { request, withQuery } from '../../workspace-request'

import { TicketActivity } from './TicketActivity'
import { TicketDescription } from './TicketDescription'
import { TicketHeader } from './TicketHeader'
import { TicketProperties } from './TicketProperties'
import { AttentionNote, Prerequisites, TicketResult } from './TicketSections'

import type {
  BoardArtifactItem,
  BoardBotOption,
  BoardCardDetailResponse,
  BoardCardItem,
  BoardMemberOption,
  BoardProjectOption,
  BoardSummary,
} from './types'

type BoardTicketDetailViewProps = {
  teamId: string
  boardId: string
  cardId: string
  boards: BoardSummary[]
  boardCards: BoardCardItem[]
  bots: BoardBotOption[]
  projects: BoardProjectOption[]
  members: BoardMemberOption[]
  onBack: () => void
  onSelectCard: (cardId: string) => void
  onSelectBoard: (boardId: string) => void
  onOpenConversation: (sessionId: string) => void
  onBoardChanged: () => void
}

export function BoardTicketDetailView({
  teamId,
  boardId,
  cardId,
  boards,
  boardCards,
  bots,
  projects,
  members,
  onBack,
  onSelectCard,
  onSelectBoard,
  onOpenConversation,
  onBoardChanged,
}: BoardTicketDetailViewProps) {
  const detailQuery = useQuery({
    queryKey: ['workspace-board-card', teamId, boardId, cardId],
    queryFn: () =>
      request<BoardCardDetailResponse>(
        withQuery(`/agent/boards/${boardId}/cards/${cardId}`, { teamId }),
      ),
    refetchInterval: (query) => (query.state.data?.card.start_requested ? 2000 : false),
  })
  const card = detailQuery.data?.card
  const board = detailQuery.data?.board
  const columns = detailQuery.data?.columns ?? []

  const [titleDraft, setTitleDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Drafts follow the server copy whenever it changes underneath them.
  const [syncedRevision, setSyncedRevision] = useState<string | null>(null)
  const revisionKey = card ? `${card.id}:${card.revision}` : null

  if (card && revisionKey !== syncedRevision) {
    setSyncedRevision(revisionKey)
    setTitleDraft(card.title)
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea, [role="menu"]')

      if (e.key === 'Escape' && !typing && !e.defaultPrevented) onBack()
    }
    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onBack])

  /** Runs one card action. `leaving` actions navigate away instead of reloading this card. */
  async function mutate(
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body?: unknown,
    after?: () => void,
    leaving = false,
  ) {
    if (busy) return
    setBusy(true)
    try {
      await request(withQuery(path, { teamId }), method, body)
      if (!leaving) await detailQuery.refetch()
      onBoardChanged()
      after?.()
    } catch (cause) {
      toast.apiError(t('Board action failed'), cause)
      void detailQuery.refetch()
    } finally {
      setBusy(false)
    }
  }

  async function downloadArtifact(file: BoardArtifactItem) {
    try {
      await api.fileTransferDownloadOne({ teamId, ...file, fileName: file.name })
    } catch (cause) {
      toast.apiError(t('Download failed'), cause)
    }
  }

  async function moveToBoard(target: BoardSummary) {
    if (!card) return
    try {
      const dest = await request<{ columns: { id: string }[] }>(
        withQuery(`/agent/boards/${target.id}`, { teamId }),
      )
      const firstCol = dest.columns[0]

      if (!firstCol) return
      await mutate(
        `/agent/boards/${boardId}/cards/${card.id}/move`,
        'POST',
        { expected_revision: card.revision, target_board_id: target.id, column_id: firstCol.id },
        () => onSelectBoard(target.id),
        true,
      )
    } catch (cause) {
      toast.apiError(t('Could not move ticket'), cause)
    }
  }

  if (detailQuery.isPending) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-tertiary">
        {t('Loading ticket…')}
      </div>
    )
  }

  if (detailQuery.isError || !card || !board) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-secondary">
        <p>{t('Could not load this ticket.')}</p>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={onBack}>
            {t('Back to Board')}
          </Button>
          <Button size="sm" variant="primary" onClick={() => void detailQuery.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      </div>
    )
  }

  const cardPath = `/agent/boards/${boardId}/cards/${card.id}`
  const patch = (body: Record<string, unknown>) =>
    void mutate(cardPath, 'PATCH', { expected_revision: card.revision, ...body })

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-transparent text-primary">
      <TicketHeader
        board={board}
        card={card}
        boards={boards}
        boardCards={boardCards}
        busy={busy}
        onBack={onBack}
        onSelectCard={onSelectCard}
        onMoveToBoard={(target) => void moveToBoard(target)}
        onDelete={() => setConfirmDelete(true)}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-[1120px] grid-cols-1 gap-10 px-6 pb-16 pt-6 lg:grid-cols-[minmax(0,1fr)_260px] lg:gap-16 lg:px-12 lg:pt-10">
          <main className="min-w-0">
            <textarea
              value={titleDraft}
              disabled={busy}
              maxLength={120}
              rows={1}
              onChange={(e) => setTitleDraft(e.target.value.replace(/\n/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.currentTarget.blur()
                }
              }}
              onBlur={() => {
                const trimmed = titleDraft.trim()

                if (trimmed && trimmed !== card.title) patch({ title: trimmed })
                else setTitleDraft(card.title)
              }}
              aria-label={t('Ticket title')}
              className="[field-sizing:content] w-full resize-none bg-transparent text-[26px] font-semibold leading-tight tracking-tight text-primary outline-none focus-visible:shadow-none placeholder:text-tertiary"
              placeholder={t('Ticket title')}
            />

            <AttentionNote card={card} />

            <TicketDescription
              key={card.revision}
              value={card.instruction}
              disabled={busy}
              onSave={(instruction) => patch({ instruction })}
            />

            <TicketResult card={card} onDownload={(file) => void downloadArtifact(file)} />

            <Prerequisites
              card={card}
              boardCards={boardCards}
              columns={columns}
              busy={busy}
              onChange={(ids) => patch({ dependency_ids: ids })}
              onOpen={onSelectCard}
            />

            <TicketActivity
              comments={detailQuery.data?.comments ?? []}
              teamBoard={board.visibility === 'team'}
              columns={columns}
              bots={bots}
              members={members}
              busy={busy}
              onComment={(body, mentions, done) =>
                void mutate(`${cardPath}/comments`, 'POST', { body, mentions }, done)
              }
            />
          </main>

          <TicketProperties
            key={card.id}
            card={card}
            columns={columns}
            bots={bots}
            projects={projects}
            busy={busy}
            onPatch={patch}
            onMove={(columnId) =>
              void mutate(`${cardPath}/move`, 'POST', {
                expected_revision: card.revision,
                column_id: columnId,
              })
            }
            onCommand={(command, information) =>
              void mutate(`${cardPath}/${command}`, 'POST', {
                expected_revision: card.revision,
                ...(command === 'resume' ? { information: information ?? '' } : {}),
              })
            }
            onOpenConversation={onOpenConversation}
          />
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        destructive
        title={t('Delete {key}?', { key: card.key })}
        description={t(
          'The ticket and its comments are removed for everyone. This cannot be undone.',
        )}
        confirmLabel={t('Delete ticket')}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => mutate(cardPath, 'DELETE', undefined, onBack, true)}
      />
    </div>
  )
}
