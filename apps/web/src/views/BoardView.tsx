import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MotionConfig, motion } from 'framer-motion'
import { Plus, Search, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'

import { ConfirmDialog } from '../components/ConfirmDialog'
import { Button } from '../components/ui/button'
import { AppSelect } from '../components/ui/select'
import { Switch } from '../components/ui/Switch'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { request, withQuery } from '../workspace-request'

import {
  BoardSettingsDialog,
  CreateBoardDialog,
  DeleteColumnDialog,
  ResumeCardDialog,
} from './board/BoardDialogs'
import { BoardFilterMenu, BoardSwitcherMenu } from './board/BoardMenus'
import { BoardTicketDetailView } from './board/BoardTicketDetailView'
import { CardContextMenu } from './board/CardMenus'
import { ColumnMenu } from './board/ColumnMenu'
import { CategoryIcon } from './board/icons'
import { TicketCard } from './board/TicketCard'
import { CATEGORY_OPTIONS, NO_FILTERS, previewColumns } from './board/types'
import { useBoardDrag } from './board/useBoardDrag'

import type { CardMenuContext } from './board/CardMenus'
import type {
  BoardCardItem,
  BoardColumnItem,
  BoardDetailResponse,
  BoardsListResponse,
  BoardFilters,
  ColumnCategory,
} from './board/types'
import type { ReactNode } from 'react'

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
  onFilterChange,
  onOpenConversation,
}: {
  teamId: string
  currentUserId: string | undefined
  filter?: string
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

  const boardsList = useQuery({
    queryKey: ['workspace-boards', teamId, currentUserId],
    queryFn: () => request<BoardsListResponse>(withQuery('/agent/boards', { teamId })),
    enabled: Boolean(currentUserId),
  })

  const effectiveBoardId = selectedBoardId ?? boardsList.data?.boards[0]?.id

  const boardDetail = useQuery({
    queryKey: ['workspace-board-detail', teamId, currentUserId, effectiveBoardId],
    queryFn: () =>
      request<BoardDetailResponse>(withQuery(`/agent/boards/${effectiveBoardId}`, { teamId })),
    enabled: Boolean(currentUserId && effectiveBoardId),
    refetchInterval: (query) =>
      query.state.data?.cards.some((card) => card.start_requested) ? 2000 : false,
  })

  // View & filter state
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<BoardFilters>(NO_FILTERS)

  // Menus & dialogs
  const [busy, setBusy] = useState(false)
  const [createBoardOpen, setCreateBoardOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [editingColId, setEditingColId] = useState<string | null>(null)
  const [editingColName, setEditingColName] = useState('')
  const [addingColumn, setAddingColumn] = useState(false)
  const [newColName, setNewColName] = useState('')
  const [newColCategory, setNewColCategory] = useState<ColumnCategory>('unstarted')
  const [newColAutoStart, setNewColAutoStart] = useState(false)
  const [deletingCol, setDeletingCol] = useState<BoardColumnItem | null>(null)
  const [resumingCard, setResumingCard] = useState<BoardCardItem | null>(null)
  const [deletingCard, setDeletingCard] = useState<BoardCardItem | null>(null)
  const [cardMenuAt, setCardMenuAt] = useState<{ id: string; x: number; y: number } | null>(null)

  // Quick-add card
  const [quickAddColId, setQuickAddColId] = useState<string | null>(null)
  const [quickAddTitle, setQuickAddTitle] = useState('')
  const [quickAddAssignee, setQuickAddAssignee] = useState('')
  const [quickAddProject, setQuickAddProject] = useState('')

  function navigateBoard(boardId?: string, cardId?: string) {
    setSelectedBoardId(boardId)
    setSelectedCardId(cardId)
    if (onFilterChange) {
      const next = [boardId, cardId].filter(Boolean).join('/')

      onFilterChange(next)
    }
  }

  async function refreshAll() {
    await Promise.all([
      boardsList.refetch(),
      effectiveBoardId ? boardDetail.refetch() : Promise.resolve(),
    ])
  }

  async function mutate(
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body?: unknown,
    onSuccess?: (result: unknown) => void,
  ) {
    if (busy) return
    setBusy(true)
    try {
      const result = await request(withQuery(path, { teamId }), method, body)

      await refreshAll()
      onSuccess?.(result)
    } catch (cause) {
      toast.apiError(t('Board action failed'), cause)
      // Roll back optimistic drag updates to the server's truth.
      void refreshAll()
    } finally {
      setBusy(false)
    }
  }

  const data = boardDetail.data
  const activeBoard = data?.board ?? boardsList.data?.boards[0]
  const allBoards = data?.boards ?? boardsList.data?.boards ?? []
  const columns = useMemo(
    () => [...(data?.columns ?? [])].sort((a, b) => a.order - b.order),
    [data?.columns],
  )
  const allCards = useMemo(
    () => [...(data?.cards ?? [])].sort((a, b) => a.order - b.order),
    [data?.cards],
  )
  const bots = data?.bots ?? boardsList.data?.bots ?? []
  const projects = data?.projects ?? boardsList.data?.projects ?? []
  const members = data?.members ?? boardsList.data?.members ?? []

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase()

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
  }, [allCards, search, filters])

  const detailKey = ['workspace-board-detail', teamId, currentUserId, effectiveBoardId]

  function handleMoveCard(cardId: string, targetColumnId: string, beforeCardId: string | null) {
    if (!effectiveBoardId || busy) return
    const card = allCards.find((c) => c.id === cardId)

    if (!card) return
    const colCards = allCards.filter((c) => c.column_id === targetColumnId && c.id !== cardId)
    const idx = beforeCardId ? colCards.findIndex((c) => c.id === beforeCardId) : -1
    const prevOrder = idx > 0 ? colCards[idx - 1].order : idx === 0 ? 0 : undefined
    const nextOrder =
      idx >= 0
        ? (prevOrder! + colCards[idx].order) / 2
        : (colCards[colCards.length - 1]?.order ?? 0) + 1000

    // Optimistic: the card lands where it was dropped; a poll in flight must not undo it.
    void queryClient.cancelQueries({ queryKey: detailKey })
    queryClient.setQueryData<BoardDetailResponse>(
      detailKey,
      (prev) =>
        prev && {
          ...prev,
          cards: prev.cards.map((item) =>
            item.id === cardId ? { ...item, column_id: targetColumnId, order: nextOrder } : item,
          ),
        },
    )

    void mutate(`/agent/boards/${effectiveBoardId}/cards/${cardId}/move`, 'POST', {
      expected_revision: card.revision,
      column_id: targetColumnId,
      order: nextOrder,
    })
  }

  function handleMoveColumn(columnId: string, index: number) {
    if (!effectiveBoardId || busy) return
    const columnIds = columns.map((c) => c.id).filter((id) => id !== columnId)

    columnIds.splice(index, 0, columnId)

    void queryClient.cancelQueries({ queryKey: detailKey })
    queryClient.setQueryData<BoardDetailResponse>(detailKey, (prev) => {
      if (!prev) return prev
      const orderMap = new Map(columnIds.map((id, i) => [id, (i + 1) * 1000]))

      return {
        ...prev,
        columns: prev.columns.map((c) => ({ ...c, order: orderMap.get(c.id) ?? c.order })),
      }
    })

    void mutate(`/agent/boards/${effectiveBoardId}/columns/reorder`, 'POST', {
      column_ids: columnIds,
    })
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
    onMoveCard: handleMoveCard,
    onMoveColumn: handleMoveColumn,
  })

  function cardMenu(card: BoardCardItem): CardMenuContext {
    const path = `/agent/boards/${effectiveBoardId}/cards/${card.id}`
    const rev = { expected_revision: card.revision }

    return {
      columns,
      bots,
      busy,
      actions: {
        open: () => navigateBoard(effectiveBoardId, card.id),
        move: (columnId) => handleMoveCard(card.id, columnId, null),
        patch: (body) => void mutate(path, 'PATCH', { ...rev, ...body }),
        start: () => void mutate(`${path}/start`, 'POST', rev),
        stop: () => void mutate(`${path}/stop`, 'POST', rev),
        resume: () => setResumingCard(card),
        remove: () => setDeletingCard(card),
      },
    }
  }

  function createQuickCard(columnId: string) {
    if (!effectiveBoardId || !quickAddTitle.trim()) return
    void mutate(
      `/agent/boards/${effectiveBoardId}/cards`,
      'POST',
      {
        column_id: columnId,
        title: quickAddTitle.trim(),
        assignee_agent_id: quickAddAssignee || null,
        project_id: quickAddProject || null,
      },
      () => {
        setQuickAddTitle('')
        setQuickAddColId(null)
      },
    )
  }

  function addColumn() {
    if (!effectiveBoardId || !newColName.trim()) return
    void mutate(
      `/agent/boards/${effectiveBoardId}/columns`,
      'POST',
      { name: newColName.trim(), category: newColCategory, auto_start: newColAutoStart },
      () => {
        setNewColName('')
        setNewColAutoStart(false)
        setAddingColumn(false)
      },
    )
  }

  // Full-Page Ticket Detail View
  if (effectiveBoardId && selectedCardId) {
    return (
      <BoardTicketDetailView
        teamId={teamId}
        boardId={effectiveBoardId}
        cardId={selectedCardId}
        boards={allBoards}
        boardCards={filteredCards}
        bots={bots}
        projects={projects}
        members={members}
        onBack={() => navigateBoard(effectiveBoardId)}
        onSelectCard={(nextCardId) => navigateBoard(effectiveBoardId, nextCardId)}
        onSelectBoard={(nextBoardId) => navigateBoard(nextBoardId)}
        onOpenConversation={onOpenConversation}
        onBoardChanged={() => void refreshAll()}
      />
    )
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-transparent text-primary"
      aria-label={t('Board')}
    >
      {/* Top Bar — matches Ngertiin's 44px .sheet-titlebar-row rhythm */}
      <header className="sheet-titlebar-row titlebar-drag flex shrink-0 items-center justify-between gap-3 pl-3 pr-3">
        <div className="titlebar-no-drag flex min-w-0 items-center gap-1">
          {activeBoard ? (
            <BoardSwitcherMenu
              activeBoard={activeBoard}
              boards={allBoards}
              onSelect={(boardId) => navigateBoard(boardId)}
              onCreate={() => setCreateBoardOpen(true)}
              onSettings={() => setSettingsOpen(true)}
            />
          ) : (
            <span className="px-1.5 text-[13px] font-medium text-secondary" role="status">
              {boardsList.isPending ? t('Loading boards…') : t('Board')}
            </span>
          )}
        </div>

        {/* Right: Ticket count, Search, Filter */}
        <div className="titlebar-no-drag flex items-center gap-1.5">
          <span className="hidden pr-1 text-[12px] text-tertiary tabular-nums sm:inline">
            {filteredCards.length} {filteredCards.length === 1 ? t('ticket') : t('tickets')}
          </span>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-tertiary" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search')}
              className="h-7 w-40 rounded-md border border-line-control/75 bg-surface-sunken/80 pl-8 pr-2.5 text-[12.5px] text-primary outline-none transition-colors placeholder:text-tertiary focus:border-line-focus sm:w-44"
            />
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
          <Button size="sm" variant="secondary" onClick={() => void refreshAll()}>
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
            ref={bindScroller}
            className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden px-4 pb-4 pt-2"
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
                const colCards = filteredCards.filter(
                  (c) =>
                    c.column_id === col.id && !(preview?.kind === 'card' && c.id === preview.id),
                )
                const cardPlaceholder =
                  preview?.kind === 'card' && preview.columnId === col.id ? preview : null
                const placeholderAt = cardPlaceholder
                  ? cardPlaceholder.beforeId
                    ? colCards.findIndex((c) => c.id === cardPlaceholder.beforeId)
                    : colCards.length
                  : -1
                const isDropTarget = cardPlaceholder !== null

                return (
                  <motion.section
                    layout="position"
                    key={col.id}
                    ref={bindColumn(col.id)}
                    aria-label={col.name}
                    className={`flex max-h-full w-[316px] shrink-0 flex-col rounded-xl border transition-colors ${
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
                      className="group relative flex cursor-grab select-none items-center justify-between gap-2 px-3 py-2.5 active:cursor-grabbing"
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
                              const trimmed = editingColName.trim()

                              setEditingColId(null)
                              if (trimmed && trimmed !== col.name) {
                                void mutate(
                                  `/agent/boards/${activeBoard.id}/columns/${col.id}`,
                                  'PATCH',
                                  { expected_revision: col.revision, name: trimmed },
                                )
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                              if (e.key === 'Escape') setEditingColId(null)
                            }}
                            className="w-32 rounded bg-surface-raised px-1.5 py-0.5 text-[13px] font-semibold text-primary outline-none ring-1 ring-line-focus"
                          />
                        ) : (
                          <span
                            onDoubleClick={() => {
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
                          {colCards.length}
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
                          onClick={() => {
                            setQuickAddColId(col.id)
                            setQuickAddTitle('')
                            setQuickAddAssignee('')
                            setQuickAddProject(activeBoard.default_project_id ?? '')
                          }}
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
                            setEditingColId(col.id)
                            setEditingColName(col.name)
                          }}
                          onAutoStart={(next) =>
                            void mutate(
                              `/agent/boards/${activeBoard.id}/columns/${col.id}`,
                              'PATCH',
                              {
                                expected_revision: col.revision,
                                auto_start: next,
                              },
                            )
                          }
                          onCategory={(category) =>
                            void mutate(
                              `/agent/boards/${activeBoard.id}/columns/${col.id}`,
                              'PATCH',
                              {
                                expected_revision: col.revision,
                                category,
                              },
                            )
                          }
                          onDelete={() => {
                            if (allCards.some((c) => c.column_id === col.id)) setDeletingCol(col)
                            else
                              void mutate(
                                `/agent/boards/${activeBoard.id}/columns/${col.id}`,
                                'DELETE',
                                {},
                              )
                          }}
                        />
                      </div>
                    </div>

                    {/* Cards List */}
                    <div
                      ref={bindList(col.id)}
                      className="min-h-[56px] flex-1 space-y-2 overflow-y-auto px-2 pb-2.5"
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
                              ref={bindCard(card.id)}
                              onPointerDown={startDrag('card', card.id)}
                              onContextMenu={(e) => {
                                e.preventDefault()
                                setCardMenuAt({ id: card.id, x: e.clientX, y: e.clientY })
                              }}
                              onClick={() => {
                                if (!shouldSuppressClick()) navigateBoard(activeBoard.id, card.id)
                              }}
                              aria-label={card.title}
                              role="link"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                // Enter on a picker inside the card belongs to that picker.
                                if (e.key === 'Enter' && e.target === e.currentTarget)
                                  navigateBoard(activeBoard.id, card.id)
                              }}
                              className="select-none rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
                            >
                              <TicketCard
                                card={card}
                                category={col.category}
                                project={projects.find((p) => p.id === card.project_id) ?? null}
                                menu={cardMenu(card)}
                              />
                            </motion.div>
                          )}
                        </BoardSlot>
                      ))}

                      {/* Inline Quick-Add Card */}
                      {quickAddColId === col.id && (
                        <div className="rounded-xl border border-line-focus bg-surface-raised p-3 shadow-lg">
                          <input
                            autoFocus
                            maxLength={120}
                            value={quickAddTitle}
                            disabled={busy}
                            onChange={(e) => setQuickAddTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && quickAddTitle.trim()) {
                                createQuickCard(col.id)
                              }
                              if (e.key === 'Escape') setQuickAddColId(null)
                            }}
                            placeholder={t('Ticket title…')}
                            className="w-full bg-transparent text-[13px] font-medium text-primary outline-none focus-visible:shadow-none placeholder:text-tertiary"
                          />
                          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                            <AppSelect
                              size="sm"
                              ariaLabel={t('Assignee')}
                              value={quickAddAssignee}
                              disabled={busy}
                              onValueChange={setQuickAddAssignee}
                              triggerClassName="w-full text-[12px]"
                              options={[
                                { value: '', label: t('Unassigned') },
                                ...bots.map((b) => ({ value: b.id, label: b.name })),
                              ]}
                            />
                            <AppSelect
                              size="sm"
                              ariaLabel={t('Project')}
                              value={quickAddProject}
                              disabled={busy}
                              onValueChange={setQuickAddProject}
                              triggerClassName="w-full text-[12px]"
                              options={[
                                { value: '', label: t('No project') },
                                ...projects.map((p) => ({ value: p.id, label: p.name })),
                              ]}
                            />
                          </div>
                          <div className="mt-2.5 flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setQuickAddColId(null)}
                            >
                              {t('Cancel')}
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busy || !quickAddTitle.trim()}
                              onClick={() => createQuickCard(col.id)}
                            >
                              {t('Create')}
                            </Button>
                          </div>
                        </div>
                      )}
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
                        if (e.key === 'Escape') setAddingColumn(false)
                      }}
                      placeholder={t('Column name')}
                      className="w-full rounded-lg border border-line-control bg-surface-sheet px-2.5 py-1.5 text-[12.5px] text-primary outline-none placeholder:text-tertiary focus:border-line-focus"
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
                      <Button size="sm" variant="ghost" onClick={() => setAddingColumn(false)}>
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

      {/* Drag overlay: an opaque copy that follows the pointer */}
      {preview && (
        <motion.div
          style={{ x: overlay.x, y: overlay.y, width: preview.width }}
          className="pointer-events-none fixed left-0 top-0 z-[1000]"
        >
          {preview.kind === 'card'
            ? (() => {
                const card = allCards.find((c) => c.id === preview.id)

                return card ? (
                  <TicketCard
                    card={card}
                    category={columns.find((c) => c.id === card.column_id)?.category ?? 'unstarted'}
                    project={projects.find((p) => p.id === card.project_id) ?? null}
                    lifted
                  />
                ) : null
              })()
            : (() => {
                const col = columns.find((c) => c.id === preview.id)

                if (!col) return null
                const colCards = filteredCards.filter((c) => c.column_id === col.id)

                return (
                  <div
                    style={{ maxHeight: preview.height }}
                    className="flex rotate-[1deg] flex-col overflow-hidden rounded-xl border border-line-control bg-surface-sunken shadow-[0_24px_60px_-16px_rgba(0,0,0,0.5)]"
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
                      {colCards.map((card) => (
                        <TicketCard
                          key={card.id}
                          card={card}
                          category={col.category}
                          project={projects.find((p) => p.id === card.project_id) ?? null}
                        />
                      ))}
                    </div>
                  </div>
                )
              })()}
        </motion.div>
      )}

      {/* Dialogs */}
      <CreateBoardDialog
        open={createBoardOpen}
        busy={busy}
        projects={projects}
        onClose={() => setCreateBoardOpen(false)}
        onSubmit={(payload) =>
          void mutate('/agent/boards', 'POST', payload, (res) => {
            setCreateBoardOpen(false)
            const created = (res as { board?: { id: string } })?.board

            if (created?.id) navigateBoard(created.id)
          })
        }
      />

      <BoardSettingsDialog
        key={activeBoard?.id}
        board={settingsOpen ? (activeBoard ?? null) : null}
        busy={busy}
        projects={projects}
        onClose={() => setSettingsOpen(false)}
        onSubmit={(payload) => {
          if (!activeBoard) return
          void mutate(`/agent/boards/${activeBoard.id}`, 'PATCH', payload, () =>
            setSettingsOpen(false),
          )
        }}
      />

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
            () => setDeletingCol(null),
          )
        }}
      />

      <ResumeCardDialog
        card={resumingCard}
        busy={busy}
        onClose={() => setResumingCard(null)}
        onSubmit={(information) => {
          if (!activeBoard || !resumingCard) return
          void mutate(
            `/agent/boards/${activeBoard.id}/cards/${resumingCard.id}/resume`,
            'POST',
            { expected_revision: resumingCard.revision, information },
            () => setResumingCard(null),
          )
        }}
      />
      {cardMenuAt &&
        (() => {
          const card = allCards.find((c) => c.id === cardMenuAt.id)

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
        onConfirm={() =>
          deletingCard
            ? mutate(
                `/agent/boards/${effectiveBoardId}/cards/${deletingCard.id}`,
                'DELETE',
                undefined,
                () => setDeletingCard(null),
              )
            : undefined
        }
      />
    </div>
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
