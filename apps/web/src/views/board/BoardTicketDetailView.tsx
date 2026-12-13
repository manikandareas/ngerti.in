import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isWorkspaceAgentChangesConnected, onWorkspaceAgentChanges } from '../../workspace-events'
import { request, withQuery } from '../../workspace-request'

import { TicketActivity } from './TicketActivity'
import { TicketDescription } from './TicketDescription'
import { TicketHeader } from './TicketHeader'
import { TicketProperties } from './TicketProperties'
import { AttentionNote, Prerequisites, TicketResult } from './TicketSections'
import { autoSizeTextarea, awaitingBots } from './types'

import type {
  BoardArtifactItem,
  BoardBotOption,
  BoardCardDetailResponse,
  BoardCardItem,
  BoardCommentItem,
  BoardDetailResponse,
  BoardMemberOption,
  BoardProjectOption,
  BoardSummary,
} from './types'

type BoardTicketDetailViewProps = {
  teamId: string
  currentUserId: string | undefined
  boardId: string
  cardId: string
  boards: BoardSummary[]
  /** Filtered cards for Prev/Next stepping. */
  boardCards: BoardCardItem[]
  /** Complete board cards so Prerequisites stay visible regardless of board filters. */
  allCards: BoardCardItem[]
  bots: BoardBotOption[]
  projects: BoardProjectOption[]
  members: BoardMemberOption[]
  onBack: () => void
  onSelectCard: (cardId: string) => void
  onSelectBoard: (boardId: string) => void
  onOpenConversation: (sessionId: string) => void
  onBoardChanged: (updatedCard?: BoardCardItem) => void
}

export function BoardTicketDetailView({
  teamId,
  currentUserId,
  boardId,
  cardId,
  boards,
  boardCards,
  allCards,
  bots,
  projects,
  members,
  onBack,
  onSelectCard,
  onSelectBoard,
  onOpenConversation,
  onBoardChanged,
}: BoardTicketDetailViewProps) {
  const queryClient = useQueryClient()
  const cardQueryKey = ['workspace-board-card', teamId, currentUserId, boardId, cardId] as const
  const [sseConnected, setSseConnected] = useState(() => isWorkspaceAgentChangesConnected(teamId))

  useEffect(() => {
    return onWorkspaceAgentChanges((change) => {
      if (change.teamId === teamId && typeof change.connected === 'boolean') {
        setSseConnected(change.connected)
      }
    })
  }, [teamId])

  const detailQuery = useQuery({
    queryKey: cardQueryKey,
    queryFn: ({ signal }) =>
      request<BoardCardDetailResponse>(
        withQuery(`/agent/boards/${boardId}/cards/${cardId}`, { teamId }),
        'GET',
        undefined,
        30_000,
        signal,
      ),
    enabled: Boolean(currentUserId),
    // SSE pushes live card/comment updates; keep a light 15s safety poll when SSE is up, 2s if disconnected.
    refetchInterval: (query) => {
      const data = query.state.data
      const active = Boolean(
        data?.card.start_requested || awaitingBots(data?.comments ?? []).length,
      )

      const interval = sseConnected ? 15_000 : 2000

      return active ? interval : false
    },
  })
  const card = detailQuery.data?.card
  const board = detailQuery.data?.board
  const columns = detailQuery.data?.columns ?? []

  const [titleDraft, setTitleDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const titleFocused = useRef(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)

  const serverTitle = card?.title ?? ''

  useEffect(() => {
    if (!titleFocused.current && card) setTitleDraft(serverTitle)
  }, [card, serverTitle])

  useLayoutEffect(() => {
    autoSizeTextarea(titleRef.current)
  }, [titleDraft])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null
      const blocked =
        target?.closest('input, textarea, [role="menu"], [role="dialog"], [role="alertdialog"]') ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')

      if (e.key === 'Escape' && !blocked && !e.defaultPrevented) onBack()
    }
    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onBack])

  /** Runs one card action and patches local caches without redundant full-board refetches. */
  async function mutate(
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body?: unknown,
    after?: () => void,
    leaving = false,
  ): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    try {
      const result = await request<unknown>(withQuery(path, { teamId }), method, body)

      if (!leaving) {
        // Optimistically patch detail query from the response, then refresh comments/activity only when needed.
        if (result && typeof result === 'object' && 'comment' in result) {
          const comment = (result as { comment: BoardCommentItem }).comment

          queryClient.setQueryData<BoardCardDetailResponse>(
            cardQueryKey,
            (prev) => prev && { ...prev, comments: [...prev.comments, comment] },
          )
        } else if (result && typeof result === 'object' && 'id' in result && 'revision' in result) {
          const updatedCard = result as BoardCardItem

          queryClient.setQueryData<BoardCardDetailResponse>(
            cardQueryKey,
            (prev) => prev && { ...prev, card: updatedCard },
          )
          onBoardChanged(updatedCard)
          // Refresh card detail in background so newly recorded server activity entries appear.
          void detailQuery.refetch()
        } else {
          await detailQuery.refetch()
          onBoardChanged()
        }
      } else {
        queryClient.removeQueries({ queryKey: cardQueryKey })
        onBoardChanged()
      }
      after?.()

      return true
    } catch (cause) {
      toast.apiError(t('Board action failed'), cause)
      void detailQuery.refetch()

      return false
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
    if (!card || busy) return
    setBusy(true)
    try {
      const dest = await request<BoardDetailResponse>(
        withQuery(`/agent/boards/${target.id}`, { teamId }),
      )
      const firstCol = dest.columns[0]

      if (!firstCol) {
        toast.error(t('Target board has no columns.'))

        return
      }
      await request(
        withQuery(`/agent/boards/${boardId}/cards/${card.id}/move`, { teamId }),
        'POST',
        { expected_revision: card.revision, target_board_id: target.id, column_id: firstCol.id },
      )
      queryClient.removeQueries({ queryKey: cardQueryKey })
      await queryClient.invalidateQueries({
        queryKey: ['workspace-board-detail', teamId, currentUserId, target.id],
      })
      onBoardChanged()
      onSelectBoard(target.id)
    } catch (cause) {
      toast.apiError(t('Could not move ticket'), cause)
      void detailQuery.refetch()
    } finally {
      setBusy(false)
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
    mutate(cardPath, 'PATCH', { expected_revision: card.revision, ...body })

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

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
        <div className="mx-auto grid w-full max-w-[1120px] grid-cols-1 gap-10 px-6 pb-16 pt-6 @3xl:grid-cols-[minmax(0,1fr)_260px] @3xl:gap-16 @3xl:px-12 @3xl:pt-10">
          <main className="min-w-0">
            <textarea
              ref={titleRef}
              value={titleDraft}
              disabled={busy}
              maxLength={120}
              rows={1}
              onFocus={() => {
                titleFocused.current = true
              }}
              onChange={(e) => setTitleDraft(e.target.value.replace(/\n/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.currentTarget.blur()
                }
                if (e.key === 'Escape') {
                  setTitleDraft(card.title)
                  e.currentTarget.blur()
                }
              }}
              onBlur={() => {
                titleFocused.current = false
                const trimmed = titleDraft.trim()

                if (trimmed && trimmed !== card.title) {
                  void patch({ title: trimmed }).then((ok) => {
                    if (!ok) setTitleDraft(card.title)
                  })
                } else {
                  setTitleDraft(card.title)
                }
              }}
              aria-label={t('Ticket title')}
              className="w-full resize-none overflow-hidden bg-transparent text-[26px] font-semibold leading-tight tracking-tight text-primary outline-none focus-visible:shadow-none placeholder:text-tertiary"
              placeholder={t('Ticket title')}
            />

            <AttentionNote card={card} />

            <TicketDescription
              key={card.id}
              value={card.instruction}
              disabled={busy}
              onSave={(instruction) => patch({ instruction })}
            />

            <TicketResult card={card} onDownload={(file) => void downloadArtifact(file)} />

            <Prerequisites
              card={card}
              boardCards={allCards}
              columns={columns}
              busy={busy}
              onChange={(ids) => void patch({ dependency_ids: ids })}
              onOpen={onSelectCard}
            />

            <TicketActivity
              key={card.id}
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
        onConfirm={async () => {
          await mutate(cardPath, 'DELETE', undefined, onBack, true)
        }}
      />
    </div>
  )
}
