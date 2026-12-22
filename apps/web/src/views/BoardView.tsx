import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { MotionConfig, motion } from 'framer-motion'
import { Plus, Search, Zap } from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { ConfirmDialog } from '../components/ConfirmDialog'
import { Button } from '../components/ui/button'
import { AppSelect } from '../components/ui/select'
import { Switch } from '../components/ui/Switch'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import {
  followWorkspaceAgentChanges,
  isWorkspaceAgentChangesConnected,
  onWorkspaceAgentChanges,
} from '../workspace-events'
import { request, withQuery } from '../workspace-request'

import { DeleteColumnDialog, ResumeCardDialog } from './board/BoardDialogs'
import { BoardFilterMenu, BoardSwitcherMenu } from './board/BoardMenus'
import { BoardTicketDetailView } from './board/BoardTicketDetailView'
import { AnchoredCardPicker, CardContextMenu } from './board/CardMenus'
import { ColumnMenu } from './board/ColumnMenu'
import { CategoryIcon } from './board/icons'
import { NewTicketDialog } from './board/NewTicketDialog'
import { TicketCard } from './board/TicketCard'
import { CATEGORY_OPTIONS, NO_FILTERS, previewColumns } from './board/types'
import { useBoardDrag } from './board/useBoardDrag'
import { useBoardSearch } from './board/useBoardSearch'

import type { CardMenuContext, CardPickerKind } from './board/CardMenus'
import type {
  BoardCardItem,
  BoardColumnItem,
  BoardDetailResponse,
  BoardsListResponse,
  BoardFilters,
  BoardSummary,
  ColumnCategory,
} from './board/types'
import type { ReactNode } from 'react'

const EMPTY_COLUMNS: BoardColumnItem[] = []
const EMPTY_CARDS: BoardCardItem[] = []
const MAX_COLUMN_OVERLAY_CARDS = 6

function parseBoardFilter(filter?: string): { boardId?: string; cardId?: string } {
  const parts = (filter ?? '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)

  return { boardId: parts[0], cardId: parts[1] }
}

export function BoardView({
  teamId,
  currentUserId,
  filter,
  refreshKey,
  onLoading,
  onFilterChange,
  onOpenConversation,
}: {
  teamId: string
  currentUserId: string | undefined
  filter?: string
  refreshKey?: number
  onLoading?: (loading: boolean) => void
  onFilterChange?: (next: string) => void
  onOpenConversation: (id: string) => void
}) {
  const queryClient = useQueryClient()
  const { boardId: routeBoardId, cardId: routeCardId } = parseBoardFilter(filter)

  const [selectedBoardId, setSelectedBoardId] = useState<string | undefined>(routeBoardId)
  const [selectedCardId, setSelectedCardId] = useState<string | undefined>(routeCardId)

  // Follow route changes (back/forward, deep links) without an effect round-trip.
  const routeKey = `${routeBoardId ?? ''}/${routeCardId ?? ''}`
  const [syncedRoute, setSyncedRoute] = useState(routeKey)

  if (routeKey !== syncedRoute) {
    setSyncedRoute(routeKey)
    setSelectedBoardId(routeBoardId)
    setSelectedCardId(routeCardId)
  }

  // View & filter state
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [filters, setFilters] = useState<BoardFilters>(NO_FILTERS)

  // Menus & dialogs
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [editingColId, setEditingColId] = useState<string | null>(null)
  const [editingColName, setEditingColName] = useState('')
  const renameCancelledRef = useRef(false)
  const [addingColumn, setAddingColumn] = useState(false)
  const [newColName, setNewColName] = useState('')
  const [newColCategory, setNewColCategory] = useState<ColumnCategory>('unstarted')
  const [newColAutoStart, setNewColAutoStart] = useState(false)
  const [deletingCol, setDeletingCol] = useState<BoardColumnItem | null>(null)
  const [resumingCard, setResumingCard] = useState<BoardCardItem | null>(null)
  const [deletingCard, setDeletingCard] = useState<BoardCardItem | null>(null)
  const [cardMenuAt, setCardMenuAt] = useState<{ id: string; x: number; y: number } | null>(null)
  const [activePicker, setActivePicker] = useState<{
    id: string
    kind: CardPickerKind
    anchorEl: HTMLElement
  } | null>(null)

  // The column a new ticket starts in, while its dialog is open.
  const [newTicketColId, setNewTicketColId] = useState<string | null>(null)

  const boardsListKey = useMemo(
    () => ['workspace-boards', teamId, currentUserId] as const,
    [teamId, currentUserId],
  )

  const boardsList = useQuery({
    queryKey: boardsListKey,
    queryFn: ({ signal }) =>
      request<BoardsListResponse>(
        withQuery('/agent/boards', { teamId }),
        'GET',
        undefined,
        30_000,
        signal,
      ),
    enabled: Boolean(currentUserId),
  })

  const effectiveBoardId = selectedBoardId ?? boardsList.data?.boards[0]?.id
  const detailKey = useMemo(
    () => ['workspace-board-detail', teamId, currentUserId, effectiveBoardId] as const,
    [teamId, currentUserId, effectiveBoardId],
  )

  const showingDetail = Boolean(effectiveBoardId && selectedCardId)
  const [sseConnected, setSseConnected] = useState(() => isWorkspaceAgentChangesConnected(teamId))

  // Subscribe to team SSE changes so teammates' edits, Bot transitions, and comments
  // update live without aggressive 2s polling.
  useEffect(() => {
    if (!currentUserId || !teamId) return
    const stopFollow = followWorkspaceAgentChanges(teamId)
    let flushTimer: ReturnType<typeof setTimeout> | null = null
    let needsList = false
    const dirtyBoards = new Set<string>()
    const dirtyCards = new Map<string, Set<string>>()

    const flush = () => {
      flushTimer = null
      if (busyRef.current) return
      if (needsList) {
        needsList = false
        void queryClient.invalidateQueries({ queryKey: boardsListKey })
      }
      for (const boardId of dirtyBoards) {
        void queryClient.invalidateQueries({
          queryKey: ['workspace-board-detail', teamId, currentUserId, boardId],
        })
      }
      dirtyBoards.clear()
      for (const [boardId, cardIds] of dirtyCards) {
        for (const cardId of cardIds) {
          void queryClient.invalidateQueries({
            queryKey: ['workspace-board-card', teamId, currentUserId, boardId, cardId],
          })
        }
      }
      dirtyCards.clear()
    }

    const unsubscribe = onWorkspaceAgentChanges((change) => {
      if (change.teamId !== teamId) return
      if (typeof change.connected === 'boolean') {
        setSseConnected(change.connected)
        if (change.connected && effectiveBoardId) {
          dirtyBoards.add(effectiveBoardId)
          flushTimer ??= setTimeout(flush, 150)
        }

        return
      }
      if (!change.boardChanged || !change.boardId) return
      dirtyBoards.add(change.boardId)
      if (!change.cardId) needsList = true
      else {
        const set = dirtyCards.get(change.boardId) ?? new Set<string>()

        set.add(change.cardId)
        dirtyCards.set(change.boardId, set)
      }
      flushTimer ??= setTimeout(flush, 150)
    })

    return () => {
      if (flushTimer) clearTimeout(flushTimer)
      unsubscribe()
      stopFollow()
    }
  }, [teamId, currentUserId, effectiveBoardId, queryClient, boardsListKey])

  const boardDetail = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) =>
      request<BoardDetailResponse>(
        withQuery(`/agent/boards/${effectiveBoardId}`, { teamId }),
        'GET',
        undefined,
        30_000,
        signal,
      ),
    enabled: Boolean(currentUserId && effectiveBoardId),
    placeholderData: keepPreviousData,
    // With live SSE connected, fall back to a light 15s safety reconcile; poll every 2s only if SSE is down.
    refetchInterval: (query) => {
      const shouldPoll =
        !showingDetail &&
        !busyRef.current &&
        Boolean(query.state.data?.cards.some((card) => card.start_requested))

      const interval = sseConnected ? 15_000 : 2000

      return shouldPoll ? interval : false
    },
  })

  // Wire toolbar Refresh button and loading indicator.
  const lastRefreshKey = useRef(refreshKey)

  useEffect(() => {
    if (refreshKey === undefined || refreshKey === lastRefreshKey.current) return
    lastRefreshKey.current = refreshKey
    void Promise.all([
      boardsList.refetch(),
      effectiveBoardId ? boardDetail.refetch() : Promise.resolve(),
    ])
  }, [refreshKey, boardsList, boardDetail, effectiveBoardId])

  useEffect(() => {
    onLoading?.(boardsList.isFetching || boardDetail.isFetching)
  }, [onLoading, boardsList.isFetching, boardDetail.isFetching])

  const dismissFloatingMenus = useCallback(() => {
    setCardMenuAt(null)
    setActivePicker(null)
  }, [])

  function resetAddColumn() {
    setAddingColumn(false)
    setNewColName('')
    setNewColCategory('unstarted')
    setNewColAutoStart(false)
  }

  function navigateBoard(boardId?: string, cardId?: string) {
    const switchingBoards = boardId !== selectedBoardId

    setSelectedBoardId(boardId)
    setSelectedCardId(cardId)
    dismissFloatingMenus()
    if (switchingBoards) {
      setSearch('')
      setFilters(NO_FILTERS)
      setEditingColId(null)
      resetAddColumn()
      setNewTicketColId(null)
      setDeletingCol(null)
      setResumingCard(null)
      setDeletingCard(null)
    }
    if (onFilterChange) {
      const next = [boardId, cardId].filter(Boolean).join('/')

      onFilterChange(next)
    }
  }

  async function refreshBoard(targetBoardId = effectiveBoardId, includeList = false) {
    await Promise.all([
      includeList ? queryClient.invalidateQueries({ queryKey: boardsListKey }) : Promise.resolve(),
      targetBoardId
        ? queryClient.invalidateQueries({
            queryKey: ['workspace-board-detail', teamId, currentUserId, targetBoardId],
          })
        : Promise.resolve(),
    ])
  }

  async function mutate(
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body?: unknown,
    options?: {
      onSuccess?: (result: unknown) => void
      rollback?: () => void
      includeBoardsList?: boolean
      cardId?: string
      boardId?: string
      applyResult?: (result: unknown) => void
    },
  ): Promise<boolean> {
    if (busyRef.current) return false
    const targetBoardId = options?.boardId ?? effectiveBoardId

    busyRef.current = true
    setBusy(true)
    try {
      const result = await request(withQuery(path, { teamId }), method, body)

      if (options?.applyResult) {
        options.applyResult(result)
      } else {
        await refreshBoard(targetBoardId, options?.includeBoardsList)
      }
      if (options?.cardId && targetBoardId) {
        void queryClient.invalidateQueries({
          queryKey: ['workspace-board-card', teamId, currentUserId, targetBoardId, options.cardId],
        })
      }
      options?.onSuccess?.(result)

      return true
    } catch (cause) {
      toast.apiError(t('Board action failed'), cause)
      if (options?.rollback) options.rollback()
      void refreshBoard(targetBoardId, options?.includeBoardsList)

      return false
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const data = boardDetail.data
  const allBoards = data?.boards ?? boardsList.data?.boards ?? []
  const activeBoard = useMemo(
    () =>
      (data?.board.id === effectiveBoardId ? data?.board : undefined) ??
      allBoards.find((b) => b.id === effectiveBoardId) ??
      data?.board ??
      allBoards[0],
    [data?.board, allBoards, effectiveBoardId],
  )
  const boardColumns = data?.columns
  const boardCards = data?.cards
  const columns = useMemo(
    () => boardColumns ? boardColumns.toSorted((a, b) => a.order - b.order) : EMPTY_COLUMNS,
    [boardColumns],
  )
  const allCards = useMemo(
    () => boardCards ? boardCards.toSorted((a, b) => a.order - b.order) : EMPTY_CARDS,
    [boardCards],
  )
  const detailBots = data?.bots
  const listBots = boardsList.data?.bots
  const detailProjects = data?.projects
  const listProjects = boardsList.data?.projects
  const detailMembers = data?.members
  const listMembers = boardsList.data?.members

  const bots = useMemo(() => detailBots ?? listBots ?? [], [detailBots, listBots])
  const projects = useMemo(() => detailProjects ?? listProjects ?? [], [detailProjects, listProjects])
  const members = useMemo(() => detailMembers ?? listMembers ?? [], [detailMembers, listMembers])

  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const botsById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots])
  const cardsById = useMemo(() => new Map(allCards.map((c) => [c.id, c])), [allCards])

  const filteredCards = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase()

    return allCards.filter((card) => {
      if (q && !card.title.toLowerCase().includes(q) && !card.key.toLowerCase().includes(q))
        return false
      if (filters.project !== 'all' && (card.project_id ?? 'none') !== filters.project) return false
      if (filters.bot !== 'all' && (card.assignee_agent_id ?? 'none') !== filters.bot) return false
      if (filters.exec !== 'all') {
        const effectiveExec = card.run_status ?? (card.is_done ? 'done' : 'idle')

        if (effectiveExec !== filters.exec) return false
      }

      return true
    })
  }, [allCards, deferredSearch, filters])

  const filteredCardsByColumn = useMemo(() => {
    const map = new Map<string, BoardCardItem[]>()

    for (const card of filteredCards) {
      const list = map.get(card.column_id)

      if (list) list.push(card)
      else map.set(card.column_id, [card])
    }

    return map
  }, [filteredCards])

  const canvasRef = useRef<HTMLElement>(null)
  const query = deferredSearch.trim()
  const found = useMemo(
    () => (query ? columns.flatMap((c) => filteredCardsByColumn.get(c.id)?.map((card) => card.id) ?? []) : []),
    [query, columns, filteredCardsByColumn],
  )
  const { position, highlighted, step } = useBoardSearch(canvasRef, query, found)

  const patchCardInCache = useCallback(
    (boardId: string, updated: BoardCardItem) => {
      queryClient.setQueryData<BoardDetailResponse>(
        ['workspace-board-detail', teamId, currentUserId, boardId],
        (prev) => {
          if (!prev) return prev
          const exists = prev.cards.some((c) => c.id === updated.id)

          return {
            ...prev,
            cards: exists
              ? prev.cards.map((c) => (c.id === updated.id ? updated : c))
              : [...prev.cards, updated],
          }
        },
      )
    },
    [queryClient, teamId, currentUserId],
  )

  const patchColumnInCache = useCallback(
    (boardId: string, updated: BoardColumnItem) => {
      queryClient.setQueryData<BoardDetailResponse>(
        ['workspace-board-detail', teamId, currentUserId, boardId],
        (prev) => {
          if (!prev) return prev
          const exists = prev.columns.some((c) => c.id === updated.id)

          return {
            ...prev,
            columns: exists
              ? prev.columns.map((c) => (c.id === updated.id ? updated : c))
              : [...prev.columns, updated],
          }
        },
      )
    },
    [queryClient, teamId, currentUserId],
  )

  function handleMoveCard(cardId: string, targetColumnId: string, beforeCardId: string | null) {
    if (!effectiveBoardId || busyRef.current) return
    const card = cardsById.get(cardId)

    if (!card) return
    const colCards = allCards.filter((c) => c.column_id === targetColumnId && c.id !== cardId)
    const idx = beforeCardId ? colCards.findIndex((c) => c.id === beforeCardId) : -1
    const nextOrder =
      idx === 0
        ? colCards[0].order > 1
          ? colCards[0].order / 2
          : colCards[0].order - 1000
        : idx > 0
          ? (colCards[idx - 1].order + colCards[idx].order) / 2
          : (colCards[colCards.length - 1]?.order ?? 0) + 1000

    const targetBoardId = effectiveBoardId
    const key = ['workspace-board-detail', teamId, currentUserId, targetBoardId] as const
    const snapshot = queryClient.getQueryData<BoardDetailResponse>(key)

    // Optimistic: the card lands where it was dropped; cancel in-flight polls so they cannot undo it.
    void queryClient.cancelQueries({ queryKey: key })
    queryClient.setQueryData<BoardDetailResponse>(
      key,
      (prev) =>
        prev && {
          ...prev,
          cards: prev.cards.map((item) =>
            item.id === cardId ? { ...item, column_id: targetColumnId, order: nextOrder } : item,
          ),
        },
    )

    void mutate(
      `/agent/boards/${targetBoardId}/cards/${cardId}/move`,
      'POST',
      {
        expected_revision: card.revision,
        column_id: targetColumnId,
        order: nextOrder,
      },
      {
        boardId: targetBoardId,
        cardId,
        applyResult: (result) => {
          if (result && typeof result === 'object' && 'id' in result) {
            patchCardInCache(targetBoardId, result as BoardCardItem)
          }
        },
        rollback: () => {
          if (snapshot) queryClient.setQueryData(key, snapshot)
        },
      },
    )
  }

  function handleMoveColumn(columnId: string, index: number) {
    if (!effectiveBoardId || busyRef.current) return
    const columnIds = columns.map((c) => c.id).filter((id) => id !== columnId)

    columnIds.splice(index, 0, columnId)

    const targetBoardId = effectiveBoardId
    const key = ['workspace-board-detail', teamId, currentUserId, targetBoardId] as const
    const snapshot = queryClient.getQueryData<BoardDetailResponse>(key)

    void queryClient.cancelQueries({ queryKey: key })
    queryClient.setQueryData<BoardDetailResponse>(key, (prev) => {
      if (!prev) return prev
      const orderMap = new Map(columnIds.map((id, i) => [id, (i + 1) * 1000]))

      return {
        ...prev,
        columns: prev.columns.map((c) => ({ ...c, order: orderMap.get(c.id) ?? c.order })),
      }
    })

    void mutate(
      `/agent/boards/${targetBoardId}/columns/reorder`,
      'POST',
      { column_ids: columnIds },
      {
        boardId: targetBoardId,
        applyResult: (result) => {
          const updated = (result as { columns?: BoardColumnItem[] })?.columns

          if (updated) {
            queryClient.setQueryData<BoardDetailResponse>(
              key,
              (prev) => prev && { ...prev, columns: updated },
            )
          }
        },
        rollback: () => {
          if (snapshot) queryClient.setQueryData(key, snapshot)
        },
      },
    )
  }

  const {
    preview,
    overlay,
    bindScroller,
    bindColumn,
    bindList,
    bindCard,
    startDrag,
    shouldSuppressClick,
  } = useBoardDrag({
    columns,
    cards: filteredCards,
    disabled: busy || showingDetail,
    onDragStart: dismissFloatingMenus,
    onMoveCard: handleMoveCard,
    onMoveColumn: handleMoveColumn,
  })
  // A focus or toolbar update needn't measure every ticket. Keep measurements
  // for moves, drag placeholders, filtering and changes to the card contents.
  const boardLayout = useMemo(
    () => ({ columns, filteredCards, preview, editingColId, projects, bots }),
    [columns, filteredCards, preview, editingColId, projects, bots],
  )
  const bindCanvas = useCallback(
    (el: HTMLElement | null) => {
      canvasRef.current = el
      bindScroller(el)
    },
    [bindScroller],
  )

  const handleOpenPicker = useCallback(
    (cardId: string, kind: CardPickerKind, anchorEl: HTMLElement) => {
      setCardMenuAt(null)
      setActivePicker({ id: cardId, kind, anchorEl })
    },
    [],
  )

  const handleStopCard = useCallback(
    (cardId: string) => {
      const card = cardsById.get(cardId)

      if (!card || !effectiveBoardId) return
      const targetBoardId = effectiveBoardId

      void mutate(
        `/agent/boards/${targetBoardId}/cards/${card.id}/stop`,
        'POST',
        { expected_revision: card.revision },
        {
          boardId: targetBoardId,
          cardId: card.id,
          applyResult: (res) => {
            if (res && typeof res === 'object' && 'id' in res) {
              patchCardInCache(targetBoardId, res as BoardCardItem)
            }
          },
        },
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mutate reads live refs
    [cardsById, effectiveBoardId, patchCardInCache],
  )

  const handleResumeCard = useCallback(
    (cardId: string) => {
      const card = cardsById.get(cardId)

      if (card) setResumingCard(card)
    },
    [cardsById],
  )

  function cardMenu(card: BoardCardItem): CardMenuContext {
    const targetBoardId = effectiveBoardId ?? card.board_id
    const path = `/agent/boards/${targetBoardId}/cards/${card.id}`
    const rev = { expected_revision: card.revision }
    const applyCard = (res: unknown) => {
      if (res && typeof res === 'object' && 'id' in res) {
        patchCardInCache(targetBoardId, res as BoardCardItem)
      }
    }

    return {
      columns,
      bots,
      busy,
      actions: {
        open: () => navigateBoard(targetBoardId, card.id),
        move: (columnId) => handleMoveCard(card.id, columnId, null),
        patch: (body) =>
          void mutate(
            path,
            'PATCH',
            { ...rev, ...body },
            { boardId: targetBoardId, cardId: card.id, applyResult: applyCard },
          ),
        start: () =>
          void mutate(`${path}/start`, 'POST', rev, {
            boardId: targetBoardId,
            cardId: card.id,
            applyResult: applyCard,
          }),
        stop: () =>
          void mutate(`${path}/stop`, 'POST', rev, {
            boardId: targetBoardId,
            cardId: card.id,
            applyResult: applyCard,
          }),
        resume: () => setResumingCard(card),
        remove: () => setDeletingCard(card),
      },
    }
  }

  function addColumn() {
    if (!effectiveBoardId || !newColName.trim()) return
    const targetBoardId = effectiveBoardId

    void mutate(
      `/agent/boards/${targetBoardId}/columns`,
      'POST',
      { name: newColName.trim(), category: newColCategory, auto_start: newColAutoStart },
      {
        boardId: targetBoardId,
        applyResult: (res) => {
          if (res && typeof res === 'object' && 'id' in res) {
            patchColumnInCache(targetBoardId, res as BoardColumnItem)
          }
        },
        onSuccess: () => resetAddColumn(),
      },
    )
  }

  const dragOverlay =
    preview && typeof document !== 'undefined'
      ? createPortal(
          <motion.div
            style={{ x: overlay.x, y: overlay.y, width: preview.width }}
            className="pointer-events-none fixed left-0 top-0 z-[1000] will-change-transform"
          >
            {preview.kind === 'card'
              ? (() => {
                  const card = cardsById.get(preview.id)

                  return card ? (
                    <TicketCard
                      card={card}
                      category={
                        columns.find((c) => c.id === card.column_id)?.category ?? 'unstarted'
                      }
                      project={card.project_id ? (projectsById.get(card.project_id) ?? null) : null}
                      assigneeBot={
                        card.assignee_agent_id
                          ? (botsById.get(card.assignee_agent_id) ?? null)
                          : null
                      }
                      lifted
                    />
                  ) : null
                })()
              : (() => {
                  const col = columns.find((c) => c.id === preview.id)

                  if (!col) return null
                  const colCards = filteredCardsByColumn.get(col.id) ?? EMPTY_CARDS
                  const visiblePreviewCards = colCards.slice(0, MAX_COLUMN_OVERLAY_CARDS)
                  const hiddenCount = colCards.length - visiblePreviewCards.length

                  return (
                    <div
                      style={{ maxHeight: preview.height }}
                      className="flex rotate-[1deg] flex-col overflow-hidden rounded-xl border border-line-control bg-surface-sunken shadow-[0_18px_36px_-14px_rgba(0,0,0,0.45)]"
                    >
                      <div className="flex items-center gap-2 px-3 py-2.5">
                        <CategoryIcon category={col.category} />
                        <span className="truncate text-[13px] font-semibold text-primary">
                          {col.name}
                        </span>
                        <span className="text-[12px] font-medium text-tertiary tabular-nums">
                          {colCards.length}
                        </span>
                      </div>
                      <div className="space-y-2 px-2 pb-2.5">
                        {visiblePreviewCards.map((card) => (
                          <TicketCard
                            key={card.id}
                            card={card}
                            category={col.category}
                            project={
                              card.project_id ? (projectsById.get(card.project_id) ?? null) : null
                            }
                            assigneeBot={
                              card.assignee_agent_id
                                ? (botsById.get(card.assignee_agent_id) ?? null)
                                : null
                            }
                          />
                        ))}
                        {hiddenCount > 0 && (
                          <div className="rounded-lg border border-dashed border-line-control/70 py-1.5 text-center text-[11.5px] text-tertiary">
                            {t('+{count} more', { count: hiddenCount })}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })()}
          </motion.div>,
          document.body,
        )
      : null

  return (
    <>
      {showingDetail && effectiveBoardId && selectedCardId && (
        <BoardTicketDetailView
          key={selectedCardId}
          teamId={teamId}
          currentUserId={currentUserId}
          boardId={effectiveBoardId}
          cardId={selectedCardId}
          boards={allBoards}
          boardCards={filteredCards}
          allCards={allCards}
          bots={bots}
          projects={projects}
          members={members}
          onBack={() => navigateBoard(effectiveBoardId)}
          onSelectCard={(nextCardId) => navigateBoard(effectiveBoardId, nextCardId)}
          onSelectBoard={(nextBoardId) => navigateBoard(nextBoardId)}
          onOpenConversation={onOpenConversation}
          onBoardChanged={(updatedCard) => {
            if (updatedCard && updatedCard.board_id === effectiveBoardId) {
              patchCardInCache(effectiveBoardId, updatedCard)
            } else {
              void refreshBoard(effectiveBoardId, false)
            }
          }}
        />
      )}

      {/* Kept mounted while ticket detail is open so kanban horizontal/vertical scroll positions persist. */}
      <div
        className={
          showingDetail
            ? 'hidden'
            : 'relative flex min-h-0 flex-1 flex-col bg-transparent text-primary'
        }
        aria-label={t('Board')}
        aria-hidden={showingDetail || undefined}
      >
        {/* Top Bar — matches Ngertiin's 44px .sheet-titlebar-row rhythm */}
        <header className="sheet-titlebar-row titlebar-drag flex shrink-0 items-center justify-between gap-2 pl-3 pr-3">
          <div className="titlebar-no-drag flex min-w-0 items-center gap-1">
            {activeBoard ? (
              <BoardSwitcherMenu
                activeBoard={activeBoard}
                boards={allBoards}
                onSelect={(boardId) => navigateBoard(boardId)}
                busy={busy}
                projects={projects}
                onCreate={(payload, done) =>
                  void mutate('/agent/boards', 'POST', payload, {
                    includeBoardsList: true,
                    onSuccess: (res) => {
                      done()
                      const created = (res as { board?: { id: string } })?.board

                      if (created?.id) navigateBoard(created.id)
                    },
                  })
                }
                onSaveSettings={(payload, done) =>
                  void mutate(`/agent/boards/${activeBoard.id}`, 'PATCH', payload, {
                    boardId: activeBoard.id,
                    includeBoardsList: true,
                    applyResult: (res) => {
                      const updated = res as BoardSummary | undefined

                      if (updated?.id) {
                        queryClient.setQueryData<BoardDetailResponse>(
                          ['workspace-board-detail', teamId, currentUserId, activeBoard.id],
                          (prev) =>
                            prev && {
                              ...prev,
                              board: updated,
                              boards: prev.boards.map((b) => (b.id === updated.id ? updated : b)),
                            },
                        )
                        queryClient.setQueryData<BoardsListResponse>(
                          boardsListKey,
                          (prev) =>
                            prev && {
                              ...prev,
                              boards: prev.boards.map((b) => (b.id === updated.id ? updated : b)),
                            },
                        )
                      }
                    },
                    onSuccess: done,
                  })
                }
              />
            ) : (
              <span className="px-1.5 text-[13px] font-medium text-secondary" role="status">
                {boardsList.isPending ? t('Loading boards…') : t('Board')}
              </span>
            )}
          </div>

          {/* Right: Search, Filter */}
          <div className="titlebar-no-drag flex min-w-0 shrink-0 items-center gap-1.5">

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-tertiary" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                  e.preventDefault()
                  step(e.shiftKey ? -1 : 1)
                }}
                placeholder={t('Search')}
                className="h-7 w-28 rounded-md border border-line-control/75 bg-surface-sunken/80 pl-8 pr-11 text-[12.5px] text-primary outline-none transition-colors placeholder:text-tertiary focus:border-line-active @md:w-40 @lg:w-44"
              />
              {query && (
                <span
                  role="status"
                  className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] tabular-nums text-tertiary"
                >
                  {position}/{found.length}
                </span>
              )}
            </div>

            <BoardFilterMenu
              filters={filters}
              projects={projects}
              bots={bots}
              onChange={setFilters}
            />
          </div>
        </header>

        {(boardsList.isError || boardDetail.isError) && (
          <div className="flex items-center gap-2 px-4 py-3 text-sm text-secondary" role="alert">
            <span>
              {t('Could not load the board.')}
              {(() => {
                const cause = boardsList.error ?? boardDetail.error

                return cause instanceof Error && cause.message ? ` (${cause.message})` : ''
              })()}
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void refreshBoard(effectiveBoardId, true)}
            >
              {t('Retry')}
            </Button>
          </div>
        )}

        {/* Kanban Canvas */}
        {activeBoard && data && (
          <MotionConfig
            reducedMotion="user"
            transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.7 }}
          >
            <main
              ref={bindCanvas}
              onScroll={dismissFloatingMenus}
              className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain px-4 pb-4 pt-2"
            >
              <div className="flex h-full items-start gap-3">
                {previewColumns(columns, preview).map((col) => {
                  if (preview?.kind === 'column' && preview.id === col.id) {
                    return (
                      <motion.div
                        layout="position"
                        key={col.id}
                        ref={bindColumn(col.id)}
                        style={{ width: preview.width, height: preview.height }}
                        className="shrink-0 rounded-xl border-2 border-dashed border-line-control bg-surface-sunken/40"
                      />
                    )
                  }
                  const rawColCards = filteredCardsByColumn.get(col.id) ?? EMPTY_CARDS
                  const colCards =
                    preview?.kind === 'card'
                      ? rawColCards.filter((c) => c.id !== preview.id)
                      : rawColCards
                  const cardPlaceholder =
                    preview?.kind === 'card' && preview.columnId === col.id ? preview : null
                  const placeholderAt = cardPlaceholder
                    ? cardPlaceholder.beforeId
                      ? colCards.findIndex((c) => c.id === cardPlaceholder.beforeId)
                      : colCards.length
                    : -1
                  const isDropTarget = cardPlaceholder !== null
                  const displayCount = rawColCards.length

                  return (
                    <motion.section
                      layout="position"
                      layoutDependency={boardLayout}
                      key={col.id}
                      ref={bindColumn(col.id)}
                      aria-label={col.name}
                      className={`flex max-h-full w-[min(316px,calc(100cqw-2rem))] shrink-0 flex-col rounded-xl border transition-colors ${
                        isDropTarget
                          ? 'border-line-focus/60 bg-surface-sheet'
                          : 'border-line-control/55 bg-surface-sunken'
                      }`}
                    >
                      {/* Column Header — drag to reorder */}
                      <div
                        onPointerDown={
                          editingColId === col.id ? undefined : startDrag('column', col.id)
                        }
                        className="group relative flex cursor-grab touch-none select-none items-center justify-between gap-2 px-3 py-2.5 active:cursor-grabbing"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <CategoryIcon category={col.category} />
                          {editingColId === col.id ? (
                            <input
                              autoFocus
                              value={editingColName}
                              maxLength={60}
                              onChange={(e) => setEditingColName(e.target.value)}
                              onBlur={() => {
                                const cancelled = renameCancelledRef.current

                                renameCancelledRef.current = false
                                const trimmed = editingColName.trim()

                                setEditingColId(null)
                                if (!cancelled && trimmed && trimmed !== col.name) {
                                  const targetBoardId = activeBoard.id

                                  void mutate(
                                    `/agent/boards/${targetBoardId}/columns/${col.id}`,
                                    'PATCH',
                                    { expected_revision: col.revision, name: trimmed },
                                    {
                                      boardId: targetBoardId,
                                      applyResult: (res) => {
                                        if (res && typeof res === 'object' && 'id' in res) {
                                          patchColumnInCache(targetBoardId, res as BoardColumnItem)
                                        }
                                      },
                                    },
                                  )
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                                if (e.key === 'Escape') {
                                  renameCancelledRef.current = true
                                  setEditingColId(null)
                                }
                              }}
                              className="w-32 rounded bg-surface-raised px-1.5 py-0.5 text-[13px] font-semibold text-primary outline-none ring-1 ring-line-focus"
                            />
                          ) : (
                            <span
                              onDoubleClick={() => {
                                renameCancelledRef.current = false
                                setEditingColId(col.id)
                                setEditingColName(col.name)
                              }}
                              className="truncate text-[13px] font-semibold text-primary"
                              title={t('Double-click to rename · Drag to reorder')}
                            >
                              {col.name}
                            </span>
                          )}
                          <span className="text-[12px] font-medium text-tertiary tabular-nums">
                            {displayCount}
                          </span>
                          {col.auto_start && (
                            <span
                              title={t('Auto-start Bot when an assigned ticket enters this column')}
                              className="inline-flex items-center text-status-warning"
                            >
                              <Zap className="h-3 w-3" />
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => setNewTicketColId(col.id)}
                            className="rounded p-1 text-tertiary opacity-0 transition-opacity hover:bg-state-hover hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
                            title={t('New ticket in {name}', { name: col.name })}
                            aria-label={t('New ticket in {name}', { name: col.name })}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <ColumnMenu
                            column={col}
                            canDelete={columns.length > 1}
                            disabled={busy}
                            onRename={() => {
                              renameCancelledRef.current = false
                              setEditingColId(col.id)
                              setEditingColName(col.name)
                            }}
                            onAutoStart={(next) => {
                              const targetBoardId = activeBoard.id

                              void mutate(
                                `/agent/boards/${targetBoardId}/columns/${col.id}`,
                                'PATCH',
                                { expected_revision: col.revision, auto_start: next },
                                {
                                  boardId: targetBoardId,
                                  applyResult: (res) => {
                                    if (res && typeof res === 'object' && 'id' in res) {
                                      patchColumnInCache(targetBoardId, res as BoardColumnItem)
                                    }
                                  },
                                },
                              )
                            }}
                            onCategory={(category) =>
                              void mutate(
                                `/agent/boards/${activeBoard.id}/columns/${col.id}`,
                                'PATCH',
                                { expected_revision: col.revision, category },
                                { boardId: activeBoard.id },
                              )
                            }
                            onDelete={() => {
                              if (allCards.some((c) => c.column_id === col.id)) setDeletingCol(col)
                              else
                                void mutate(
                                  `/agent/boards/${activeBoard.id}/columns/${col.id}`,
                                  'DELETE',
                                  {},
                                  { boardId: activeBoard.id },
                                )
                            }}
                          />
                        </div>
                      </div>

                      {/* Cards List */}
                      <div
                        ref={bindList(col.id)}
                        onScroll={dismissFloatingMenus}
                        className="min-h-[56px] flex-1 space-y-2 overflow-y-auto overscroll-y-contain px-2 pb-2.5"
                      >
                        {[...colCards, null].map((card, i) => (
                          <BoardSlot
                            key={card?.id ?? 'end'}
                            placeholderHeight={
                              i === placeholderAt ? cardPlaceholder?.height : undefined
                            }
                          >
                            {card && (
                              <motion.div
                                layout="position"
                                layoutDependency={boardLayout}
                                ref={bindCard(card.id)}
                                data-card-id={card.id}
                                onPointerDown={startDrag('card', card.id)}
                                onContextMenu={(e) => {
                                  e.preventDefault()
                                  setActivePicker(null)
                                  setCardMenuAt({ id: card.id, x: e.clientX, y: e.clientY })
                                }}
                                onClick={() => {
                                  if (!shouldSuppressClick())
                                    navigateBoard(activeBoard.id, card.id)
                                }}
                                aria-label={card.title}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  // Enter/Space on a picker inside the card belongs to that picker.
                                  if (
                                    (e.key === 'Enter' || e.key === ' ') &&
                                    e.target === e.currentTarget
                                  ) {
                                    e.preventDefault()
                                    navigateBoard(activeBoard.id, card.id)
                                  }
                                }}
                                className={`scroll-mx-4 touch-none select-none rounded-xl outline outline-2 -outline-offset-2 transition-[outline-color] focus-visible:ring-2 focus-visible:ring-line-focus ${
                                  highlighted === card.id ? 'outline-line-focus' : 'outline-transparent'
                                }`}
                              >
                                <TicketCard
                                  card={card}
                                  category={col.category}
                                  project={
                                    card.project_id
                                      ? (projectsById.get(card.project_id) ?? null)
                                      : null
                                  }
                                  assigneeBot={
                                    card.assignee_agent_id
                                      ? (botsById.get(card.assignee_agent_id) ?? null)
                                      : null
                                  }
                                  busy={busy}
                                  onOpenPicker={handleOpenPicker}
                                  onStop={handleStopCard}
                                  onResume={handleResumeCard}
                                />
                              </motion.div>
                            )}
                          </BoardSlot>
                        ))}
                      </div>
                    </motion.section>
                  )
                })}

                {/* + Add Column */}
                <div className="w-[276px] shrink-0">
                  {addingColumn ? (
                    <div className="space-y-2.5 rounded-xl border border-line-control bg-surface-raised p-3">
                      <input
                        autoFocus
                        maxLength={60}
                        value={newColName}
                        disabled={busy}
                        onChange={(e) => setNewColName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && newColName.trim()) {
                            addColumn()
                          }
                          if (e.key === 'Escape') resetAddColumn()
                        }}
                        placeholder={t('Column name')}
                        className="w-full rounded-lg border border-line-control bg-surface-sheet px-2.5 py-1.5 text-[12.5px] text-primary outline-none placeholder:text-tertiary focus:border-line-active"
                      />
                      <AppSelect
                        size="sm"
                        ariaLabel={t('Status type')}
                        value={newColCategory}
                        disabled={busy}
                        onValueChange={(value) => setNewColCategory(value as ColumnCategory)}
                        triggerClassName="w-full text-[12.5px]"
                        options={CATEGORY_OPTIONS.map((opt) => ({
                          value: opt.value,
                          label: t(opt.label),
                        }))}
                      />
                      <div className="flex items-center justify-between pt-0.5 text-[12px] text-secondary">
                        <span className="inline-flex items-center gap-1.5">
                          <Zap className="h-3.5 w-3.5 text-status-warning" />
                          {t('Auto-start Bot')}
                        </span>
                        <Switch
                          checked={newColAutoStart}
                          disabled={busy}
                          label={t('Auto-start Bot')}
                          onChange={setNewColAutoStart}
                        />
                      </div>
                      <div className="flex justify-end gap-1.5 pt-1">
                        <Button size="sm" variant="ghost" onClick={resetAddColumn}>
                          {t('Cancel')}
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busy || !newColName.trim()}
                          onClick={() => addColumn()}
                        >
                          {t('Add column')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAddingColumn(true)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-control bg-surface-sunken/60 py-3 text-[12.5px] font-medium text-secondary transition-colors hover:border-line-focus/60 hover:bg-surface-sheet hover:text-primary"
                    >
                      <Plus className="h-4 w-4" />
                      {t('Add column')}
                    </button>
                  )}
                </div>
              </div>
            </main>
          </MotionConfig>
        )}

        {activeBoard && data && (
          <span
            className="pointer-events-none absolute bottom-2 right-4 text-[12px] text-tertiary tabular-nums"
            role="status"
          >
            {filteredCards.length} {filteredCards.length === 1 ? t('ticket') : t('tickets')}
          </span>
        )}

        {dragOverlay}

        {/* Dialogs */}
        {activeBoard && newTicketColId && (
          <NewTicketDialog
            key={newTicketColId}
            board={activeBoard}
            columns={columns}
            columnId={newTicketColId}
            bots={bots}
            projects={projects}
            busy={busy}
            onClose={() => setNewTicketColId(null)}
            onSubmit={(payload, created) => {
              const targetBoardId = activeBoard.id

              void mutate(`/agent/boards/${targetBoardId}/cards`, 'POST', payload, {
                boardId: targetBoardId,
                applyResult: (res) => {
                  if (res && typeof res === 'object' && 'id' in res) {
                    patchCardInCache(targetBoardId, res as BoardCardItem)
                  }
                },
                onSuccess: created,
              })
            }}
          />
        )}

        <DeleteColumnDialog
          column={deletingCol}
          otherColumns={columns.filter((c) => c.id !== deletingCol?.id)}
          busy={busy}
          onClose={() => setDeletingCol(null)}
          onConfirm={(targetColumnId) => {
            if (!activeBoard || !deletingCol) return
            void mutate(
              `/agent/boards/${activeBoard.id}/columns/${deletingCol.id}`,
              'DELETE',
              { target_column_id: targetColumnId },
              {
                boardId: activeBoard.id,
                onSuccess: () => setDeletingCol(null),
              },
            )
          }}
        />

        <ResumeCardDialog
          card={resumingCard}
          busy={busy}
          onClose={() => setResumingCard(null)}
          onSubmit={(information, done) => {
            if (!activeBoard || !resumingCard) return
            const targetBoardId = activeBoard.id

            void mutate(
              `/agent/boards/${targetBoardId}/cards/${resumingCard.id}/resume`,
              'POST',
              { expected_revision: resumingCard.revision, information },
              {
                boardId: targetBoardId,
                cardId: resumingCard.id,
                applyResult: (res) => {
                  if (res && typeof res === 'object' && 'id' in res) {
                    patchCardInCache(targetBoardId, res as BoardCardItem)
                  }
                },
                onSuccess: () => {
                  done()
                  setResumingCard(null)
                },
              },
            )
          }}
        />

        {activePicker &&
          (() => {
            const card = cardsById.get(activePicker.id)

            return card ? (
              <AnchoredCardPicker
                key={`${activePicker.id}:${activePicker.kind}`}
                card={card}
                kind={activePicker.kind}
                anchorEl={activePicker.anchorEl}
                onClose={() => setActivePicker(null)}
                {...cardMenu(card)}
              />
            ) : null
          })()}

        {cardMenuAt &&
          (() => {
            const card = cardsById.get(cardMenuAt.id)

            return card ? (
              <CardContextMenu
                card={card}
                x={cardMenuAt.x}
                y={cardMenuAt.y}
                onClose={() => setCardMenuAt(null)}
                {...cardMenu(card)}
              />
            ) : null
          })()}

        <ConfirmDialog
          open={deletingCard !== null}
          destructive
          title={t('Delete {key}?', { key: deletingCard?.key ?? '' })}
          description={t(
            'The ticket and its comments are removed for everyone. This cannot be undone.',
          )}
          confirmLabel={t('Delete ticket')}
          onClose={() => setDeletingCard(null)}
          onConfirm={async () => {
            if (!deletingCard || !effectiveBoardId) return
            const targetBoardId = effectiveBoardId
            const deletedId = deletingCard.id

            await mutate(`/agent/boards/${targetBoardId}/cards/${deletedId}`, 'DELETE', undefined, {
              boardId: targetBoardId,
              cardId: deletedId,
              applyResult: () => {
                queryClient.setQueryData<BoardDetailResponse>(
                  ['workspace-board-detail', teamId, currentUserId, targetBoardId],
                  (prev) =>
                    prev && { ...prev, cards: prev.cards.filter((c) => c.id !== deletedId) },
                )
              },
              onSuccess: () => setDeletingCard(null),
            })
          }}
        />
      </div>
    </>
  )
}

/** A list slot that opens a gap where a dragged card would land. */
function BoardSlot({
  placeholderHeight,
  children,
}: {
  placeholderHeight?: number
  children: ReactNode
}) {
  return (
    <>
      {placeholderHeight !== undefined && (
        <motion.div
          layout="position"
          style={{ height: placeholderHeight }}
          className="rounded-xl border-2 border-dashed border-line-control/80 bg-surface-raised/40"
        />
      )}
      {children}
    </>
  )
}
