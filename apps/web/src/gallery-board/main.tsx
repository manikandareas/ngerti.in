import {
  Bot,
  Check,
  ChevronDown,
  FileText,
  Filter,
  FolderGit2,
  GitBranch,
  GripHorizontal,
  Layers,
  Lock,
  Moon,
  MoreHorizontal,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  Square,
  Star,
  Sun,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../index.css'
import { Button } from '../components/ui/button'
import { StatusDot } from '../components/ui/status-dot'
import { Switch } from '../components/ui/Switch'

import { BoardTicketDetail } from './BoardTicketDetail'
import { AvatarCircle, CategoryIcon, PriorityBars } from './icons'
import {
  BOTS,
  INITIAL_BOARDS,
  INITIAL_CARDS,
  INITIAL_COLUMNS,
  PROJECTS,
} from './types'

import type {
  Board,
  BoardCard,
  BoardColumn,
  BoardVisibility,
  ColumnCategory,
} from './types'

const CATEGORY_OPTIONS: { value: ColumnCategory; label: string }[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'unstarted', label: 'Todo / Unstarted' },
  { value: 'started', label: 'In Progress / Started' },
  { value: 'review', label: 'In Review' },
  { value: 'done', label: 'Done' },
  { value: 'canceled', label: 'Canceled' },
]

function BoardPrototypeApp() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [boards, setBoards] = useState<Board[]>(INITIAL_BOARDS)
  const [columns, setColumns] = useState<BoardColumn[]>(INITIAL_COLUMNS)
  const [cards, setCards] = useState<BoardCard[]>(INITIAL_CARDS)

  const [activeBoardId, setActiveBoardId] = useState<string>(INITIAL_BOARDS[0].id)
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null)

  // View & Filter state
  const [search, setSearch] = useState('')
  const [compact, setCompact] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterProject, setFilterProject] = useState<string>('all')
  const [filterBot, setFilterBot] = useState<string>('all')
  const [filterExec, setFilterExec] = useState<string>('all')

  // Menus & Dialogs
  const [boardMenuOpen, setBoardMenuOpen] = useState(false)
  const [newBoardOpen, setNewBoardOpen] = useState(false)
  const [newBoardName, setNewBoardName] = useState('')
  const [newBoardVisibility, setNewBoardVisibility] = useState<BoardVisibility>('team')
  const [newBoardProject, setNewBoardProject] = useState<string>('')

  const [boardSettingsOpen, setBoardSettingsOpen] = useState(false)
  const [editBoardName, setEditBoardName] = useState('')
  const [editBoardPrefix, setEditBoardPrefix] = useState('')
  const [editBoardProject, setEditBoardProject] = useState('')

  const [openColMenuId, setOpenColMenuId] = useState<string | null>(null)
  const [editingColId, setEditingColId] = useState<string | null>(null)
  const [editingColName, setEditingColName] = useState('')
  const [addingColumn, setAddingColumn] = useState(false)
  const [newColName, setNewColName] = useState('')
  const [newColCategory, setNewColCategory] = useState<ColumnCategory>('unstarted')
  const [newColAutoStart, setNewColAutoStart] = useState(false)

  const [deleteColModal, setDeleteColModal] = useState<{
    col: BoardColumn
    targetColId: string
  } | null>(null)

  const [resumeModalCard, setResumeModalCard] = useState<BoardCard | null>(null)
  const [resumeModalInfo, setResumeModalInfo] = useState('')

  const [quickAddColId, setQuickAddColId] = useState<string | null>(null)
  const [quickAddTitle, setQuickAddTitle] = useState('')
  const [quickAddAssignee, setQuickAddAssignee] = useState<string>('')
  const [quickAddProject, setQuickAddProject] = useState<string>('')

  // Drag & Drop state
  const [dragCardId, setDragCardId] = useState<string | null>(null)
  const [dragOverColId, setDragOverColId] = useState<string | null>(null)
  const [dragOverCardId, setDragOverCardId] = useState<string | null>(null)
  const [dragColId, setDragColId] = useState<string | null>(null)
  const [dragOverColHeaderId, setDragOverColHeaderId] = useState<string | null>(null)

  // Feedback & Simulator
  const [toast, setToast] = useState<string | null>(null)
  const [taskPreview, setTaskPreview] = useState<{
    sessionId: string
    title: string
    kind: 'work' | 'review'
    projectName: string | null
  } | null>(null)
  const [simOpen, setSimOpen] = useState(true)

  useEffect(() => {
    const html = document.documentElement

    if (theme === 'light') html.classList.add('light')
    else html.classList.remove('light')
  }, [theme])

  function showToast(msg: string) {
    setToast(msg)
  }

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3200)

    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && selectedCardId) setSelectedCardId(null)
    }
    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedCardId])

  const activeBoard = boards.find((b) => b.id === activeBoardId) ?? boards[0]

  const boardColumns = useMemo(
    () =>
      columns
        .filter((c) => c.boardId === activeBoard.id)
        .sort((a, b) => a.order - b.order),
    [columns, activeBoard.id],
  )

  const allCardsInBoard = useMemo(
    () => cards.filter((c) => c.boardId === activeBoard.id).sort((a, b) => a.order - b.order),
    [cards, activeBoard.id],
  )

  const boardCards = useMemo(() => {
    const q = search.trim().toLowerCase()

    return allCardsInBoard.filter((c) => {
      if (q && !c.title.toLowerCase().includes(q) && !c.key.toLowerCase().includes(q)) return false
      if (filterProject !== 'all' && (c.projectId ?? 'none') !== filterProject) return false
      if (filterBot !== 'all' && (c.assigneeBotId ?? 'none') !== filterBot) return false
      if (filterExec !== 'all' && c.executionState !== filterExec) return false

      return true
    })
  }, [allCardsInBoard, search, filterProject, filterBot, filterExec])

  const selectedCard = selectedCardId ? cards.find((c) => c.id === selectedCardId) ?? null : null
  const activeFilterCount =
    (filterProject !== 'all' ? 1 : 0) +
    (filterBot !== 'all' ? 1 : 0) +
    (filterExec !== 'all' ? 1 : 0)

  function isCardDone(card: BoardCard): boolean {
    const col = columns.find((c) => c.id === card.columnId)

    return col?.category === 'done' || card.executionState === 'done'
  }

  function hasUnfinishedDeps(card: BoardCard, currentCards = cards): boolean {
    return card.dependencyIds.some((depId) => {
      const dep = currentCards.find((c) => c.id === depId)

      return dep ? !isCardDone(dep) : false
    })
  }

  function appendActivity(
    cardId: string,
    body: string,
    author?: { name: string; initials: string; tone: BoardCard['comments'][number]['authorTone']; type: 'user' | 'bot' },
  ) {
    const actor = author ?? {
      name: 'Vito Manik',
      initials: 'VM',
      tone: 'sky' as const,
      type: 'user' as const,
    }

    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              comments: [
                ...c.comments,
                {
                  id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  kind: 'activity',
                  authorType: actor.type,
                  authorId: actor.name,
                  authorName: actor.name,
                  authorInitials: actor.initials,
                  authorTone: actor.tone,
                  body,
                  createdAt: 'Just now',
                },
              ],
            }
          : c,
      ),
    )
  }

  function handleUpdateCard(cardId: string, patch: Partial<BoardCard>, activityText?: string) {
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, ...patch } : c)))
    if (activityText) appendActivity(cardId, activityText)
  }

  function handleStartCard(cardId: string, viaAutoStart = false) {
    const target = cards.find((c) => c.id === cardId)

    if (!target) return
    if (!target.assigneeBotId) {
      showToast(
        viaAutoStart
          ? `Moved ${target.key} — assign a Bot first to auto-start.`
          : `Assign a Bot to ${target.key} before starting.`,
      )

      return
    }
    if (hasUnfinishedDeps(target)) {
      setCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, executionState: 'waiting_deps' } : c)),
      )
      appendActivity(cardId, 'queued — waiting on prerequisites to finish')
      showToast(`${target.key} queued: waiting on prerequisites`)

      return
    }
    const bot = BOTS.find((b) => b.id === target.assigneeBotId)
    const project = PROJECTS.find((p) => p.id === target.projectId)
    const sessionId = target.workSessionId ?? `task-${Math.floor(100 + Math.random() * 900)}`
    const createdNow = !target.workSessionId

    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              executionState: 'running',
              stage: 'work',
              workSessionId: sessionId,
              blocker: null,
            }
          : c,
      ),
    )
    appendActivity(
      cardId,
      createdNow
        ? `started execution → created Task ${sessionId}${project ? ` (Project: ${project.name})` : ''}${viaAutoStart ? ' via autoStart' : ''}`
        : `resumed Task ${sessionId}`,
      bot
        ? { name: bot.name, initials: bot.initials, tone: bot.avatarTone, type: 'bot' }
        : undefined,
    )
    showToast(
      createdNow
        ? `${bot?.name ?? 'Bot'} started ${target.key} → ${sessionId}`
        : `${bot?.name ?? 'Bot'} resumed ${target.key}`,
    )
  }

  function handleStopCard(cardId: string) {
    const target = cards.find((c) => c.id === cardId)

    if (!target) return
    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              executionState: 'blocked',
              blocker: 'Stopped manually by user.',
            }
          : c,
      ),
    )
    appendActivity(cardId, 'stopped Bot execution')
    showToast(`Stopped ${target.key}`)
  }

  function handleResumeCard(cardId: string, info: string) {
    const target = cards.find((c) => c.id === cardId)

    if (!target) return
    const bot = BOTS.find((b) => b.id === target.assigneeBotId)
    const sessionId = target.workSessionId ?? `task-${Math.floor(100 + Math.random() * 900)}`

    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              executionState: 'running',
              workSessionId: sessionId,
              blocker: null,
            }
          : c,
      ),
    )
    appendActivity(
      cardId,
      info ? `resumed with info: "${info}"` : 'resumed execution',
    )
    showToast(`Resumed ${target.key} with ${bot?.name ?? 'Bot'}`)
  }

  function unlockDependents(completedCardId: string, nextCards: BoardCard[]) {
    const waiting = nextCards.filter(
      (c) =>
        c.executionState === 'waiting_deps' &&
        c.dependencyIds.includes(completedCardId) &&
        !hasUnfinishedDeps(c, nextCards),
    )

    if (!waiting.length) return
    for (const depCard of waiting) {
      const sessionId = depCard.workSessionId ?? `task-${Math.floor(100 + Math.random() * 900)}`

      setCards((prev) =>
        prev.map((c) =>
          c.id === depCard.id
            ? { ...c, executionState: 'running', workSessionId: sessionId }
            : c,
        ),
      )
      appendActivity(
        depCard.id,
        `prerequisites completed → auto-started Task ${sessionId}`,
      )
      showToast(`Unlocked ${depCard.key} → started ${sessionId}`)
    }
  }

  function handleMoveCardColumn(cardId: string, targetColumnId: string, beforeCardId?: string | null) {
    const card = cards.find((c) => c.id === cardId)
    const targetCol = columns.find((c) => c.id === targetColumnId)

    if (!card || !targetCol) return

    const colCards = cards
      .filter((c) => c.boardId === card.boardId && c.columnId === targetColumnId && c.id !== cardId)
      .sort((a, b) => a.order - b.order)

    let nextOrder = 1000

    if (beforeCardId) {
      const idx = colCards.findIndex((c) => c.id === beforeCardId)

      if (idx === 0) nextOrder = colCards[0].order / 2
      else if (idx > 0) nextOrder = (colCards[idx - 1].order + colCards[idx].order) / 2
      else nextOrder = (colCards[colCards.length - 1]?.order ?? 0) + 1000
    } else {
      nextOrder = (colCards[colCards.length - 1]?.order ?? 0) + 1000
    }

    const colChanged = card.columnId !== targetColumnId
    const nextCards = cards.map((c) =>
      c.id === cardId
        ? {
            ...c,
            columnId: targetColumnId,
            order: nextOrder,
            executionState:
              targetCol.category === 'done' && c.executionState !== 'running'
                ? ('done' as const)
                : c.executionState,
          }
        : c,
    )

    setCards(nextCards)

    if (colChanged) {
      appendActivity(cardId, `moved to ${targetCol.name}`)
      if (targetCol.category === 'done') {
        unlockDependents(cardId, nextCards)
      } else if (targetCol.autoStart && card.executionState === 'idle') {
        handleStartCard(cardId, true)
      }
    }
  }

  function handleMoveCardBoard(cardId: string, targetBoardId: string, targetColumnId: string) {
    const targetBoard = boards.find((b) => b.id === targetBoardId)

    if (!targetBoard) return
    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? { ...c, boardId: targetBoardId, columnId: targetColumnId, order: Date.now() }
          : c,
      ),
    )
    setActiveBoardId(targetBoardId)
    showToast(`Moved ticket to ${targetBoard.name}`)
  }

  function handleDeleteCard(cardId: string) {
    const card = cards.find((c) => c.id === cardId)

    if (!card) return
    if (card.executionState === 'running') {
      showToast('Stop the running Bot before deleting this ticket.')

      return
    }
    setCards((prev) => prev.filter((c) => c.id !== cardId))
    if (selectedCardId === cardId) setSelectedCardId(null)
    showToast(`Deleted ${card.key}`)
  }

  function handleAddComment(cardId: string, body: string) {
    const newComment = {
      id: `cmt-${Date.now()}`,
      kind: 'comment' as const,
      authorType: 'user' as const,
      authorId: 'u-vito',
      authorName: 'Vito Manik',
      authorInitials: 'VM',
      authorTone: 'sky' as const,
      body,
      createdAt: 'Just now',
    }

    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, comments: [...c.comments, newComment] } : c)),
    )

    const mentionedBot = BOTS.find((b) => body.toLowerCase().includes(`@${b.name.toLowerCase()}`))

    if (mentionedBot) {
      const targetCard = cards.find((c) => c.id === cardId)

      setTimeout(() => {
        const replyBody =
          mentionedBot.id === targetCard?.assigneeBotId
            ? `Acknowledged! Updating ${targetCard.workSessionId ?? 'my task context'} with your note and continuing now.`
            : mentionedBot.role === 'chief'
              ? `Noted on ${targetCard?.key}. I can adjust columns or reassign this ticket whenever you're ready.`
              : `Saw your mention on ${targetCard?.key}. I'll verify the submitted deliverables against your note.`

        setCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  comments: [
                    ...c.comments,
                    {
                      id: `bot-cmt-${Date.now()}`,
                      kind: 'comment',
                      authorType: 'bot',
                      authorId: mentionedBot.id,
                      authorName: mentionedBot.name,
                      authorInitials: mentionedBot.initials,
                      authorTone: mentionedBot.avatarTone,
                      body: replyBody,
                      createdAt: 'Just now',
                    },
                  ],
                }
              : c,
          ),
        )
      }, 650)
    }
  }

  function handleCreateCard(columnId: string) {
    const title = quickAddTitle.trim()

    if (!title) return
    const col = columns.find((c) => c.id === columnId)
    const nextNum = activeBoard.nextNumber
    const newId = `card-${Date.now()}`
    const assigneeBotId = quickAddAssignee || null
    const projectId = quickAddProject || activeBoard.defaultProjectId || null
    const colCards = cards.filter((c) => c.boardId === activeBoard.id && c.columnId === columnId)
    const maxOrder = colCards.reduce((m, c) => Math.max(m, c.order), 0)

    const shouldAutoStart = Boolean(col?.autoStart && assigneeBotId)
    const sessionId = shouldAutoStart ? `task-${Math.floor(100 + Math.random() * 900)}` : null

    const newCard: BoardCard = {
      id: newId,
      boardId: activeBoard.id,
      columnId,
      order: maxOrder + 1000,
      key: `${activeBoard.keyPrefix}-${nextNum}`,
      title,
      instruction: '',
      priority: 'medium',
      projectId,
      assigneeBotId,
      reviewerBotId: null,
      dependencyIds: [],
      requiredArtifactName: null,
      executionState: shouldAutoStart ? 'running' : 'idle',
      stage: 'work',
      workSessionId: sessionId,
      reviewSessionId: null,
      blocker: null,
      reviewFeedback: null,
      summary: null,
      artifacts: [],
      createdAt: 'Just now',
      createdBy: 'Vito Manik',
      comments: [
        {
          id: `act-${Date.now()}`,
          kind: 'activity',
          authorType: 'user',
          authorId: 'u-vito',
          authorName: 'Vito Manik',
          authorInitials: 'VM',
          authorTone: 'sky',
          body: shouldAutoStart
            ? `created ticket in ${col?.name} (autoStart → ${sessionId})`
            : 'created the ticket',
          createdAt: 'Just now',
        },
      ],
    }

    setBoards((prev) =>
      prev.map((b) => (b.id === activeBoard.id ? { ...b, nextNumber: b.nextNumber + 1 } : b)),
    )
    setCards((prev) => [...prev, newCard])
    setQuickAddTitle('')
    setQuickAddAssignee('')
    setQuickAddProject('')
    setQuickAddColId(null)
    showToast(
      shouldAutoStart
        ? `Created ${newCard.key} and auto-started ${sessionId}`
        : `Created ${newCard.key}`,
    )
  }

  function handleAddColumn() {
    const name = newColName.trim()

    if (!name) return
    const maxOrder = boardColumns.reduce((m, c) => Math.max(m, c.order), 0)
    const col: BoardColumn = {
      id: `col-${Date.now()}`,
      boardId: activeBoard.id,
      name,
      category: newColCategory,
      order: maxOrder + 1000,
      autoStart: newColAutoStart,
    }

    setColumns((prev) => [...prev, col])
    setNewColName('')
    setNewColCategory('unstarted')
    setNewColAutoStart(false)
    setAddingColumn(false)
    showToast(`Added column "${name}"`)
  }

  function handleReorderColumn(sourceColId: string, targetColId: string) {
    if (sourceColId === targetColId) return
    const ordered = [...boardColumns]
    const fromIdx = ordered.findIndex((c) => c.id === sourceColId)
    const toIdx = ordered.findIndex((c) => c.id === targetColId)

    if (fromIdx === -1 || toIdx === -1) return
    const [moved] = ordered.splice(fromIdx, 1)

    ordered.splice(toIdx, 0, moved)
    const orderMap = new Map(ordered.map((c, idx) => [c.id, (idx + 1) * 1000]))

    setColumns((prev) =>
      prev.map((c) => (orderMap.has(c.id) ? { ...c, order: orderMap.get(c.id)! } : c)),
    )
  }

  function handleRequestDeleteColumn(col: BoardColumn) {
    const remaining = boardColumns.filter((c) => c.id !== col.id)

    if (!remaining.length) {
      showToast('A board must keep at least one column.')

      return
    }
    const count = cards.filter((c) => c.columnId === col.id).length

    if (count === 0) {
      setColumns((prev) => prev.filter((c) => c.id !== col.id))
      showToast(`Deleted column "${col.name}"`)
    } else {
      setDeleteColModal({ col, targetColId: remaining[0].id })
    }
    setOpenColMenuId(null)
  }

  function confirmDeleteColumn() {
    if (!deleteColModal) return
    const { col, targetColId } = deleteColModal

    setCards((prev) =>
      prev.map((c) => (c.columnId === col.id ? { ...c, columnId: targetColId } : c)),
    )
    setColumns((prev) => prev.filter((c) => c.id !== col.id))
    setDeleteColModal(null)
    showToast(`Deleted "${col.name}" and migrated its tickets`)
  }

  function handleCreateBoard() {
    const name = newBoardName.trim()

    if (!name) return
    const prefix =
      name
        .replace(/[^a-zA-Z]/g, '')
        .slice(0, 3)
        .toUpperCase() || 'BRD'
    const id = `board-${Date.now()}`
    const board: Board = {
      id,
      name,
      keyPrefix: prefix,
      visibility: newBoardVisibility,
      defaultProjectId: newBoardProject || null,
      starred: false,
      nextNumber: 1,
    }
    const seedCols: BoardColumn[] = [
      { id: `col-${id}-1`, boardId: id, name: 'Todo', category: 'unstarted', order: 1000, autoStart: false },
      { id: `col-${id}-2`, boardId: id, name: 'In Progress', category: 'started', order: 2000, autoStart: true },
      { id: `col-${id}-3`, boardId: id, name: 'Done', category: 'done', order: 3000, autoStart: false },
    ]

    setBoards((prev) => [...prev, board])
    setColumns((prev) => [...prev, ...seedCols])
    setActiveBoardId(id)
    setNewBoardOpen(false)
    setNewBoardName('')
    setNewBoardProject('')
    showToast(`Created ${newBoardVisibility} board "${name}"`)
  }

  function handleSaveBoardSettings() {
    const name = editBoardName.trim()
    const prefix = editBoardPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)

    if (!name || !prefix) return
    setBoards((prev) =>
      prev.map((b) =>
        b.id === activeBoard.id
          ? { ...b, name, keyPrefix: prefix, defaultProjectId: editBoardProject || null }
          : b,
      ),
    )
    setBoardSettingsOpen(false)
    showToast(`Updated board "${name}"`)
  }

  // 3-Tier Agent Tool Simulator
  function simChiefAddColumn() {
    if (boardColumns.some((c) => c.name.toLowerCase() === 'qa staging')) {
      showToast('Chief of Staff: "QA Staging" already exists on this board.')

      return
    }
    const maxOrder = boardColumns.reduce((m, c) => Math.max(m, c.order), 0)

    setColumns((prev) => [
      ...prev,
      {
        id: `col-qa-${Date.now()}`,
        boardId: activeBoard.id,
        name: 'QA Staging',
        category: 'review',
        order: maxOrder + 1000,
        autoStart: false,
      },
    ])
    showToast('Chief of Staff → board_create_column("QA Staging")')
  }

  function simBotCreateTicket() {
    const targetCol = boardColumns.find((c) => c.category === 'unstarted') ?? boardColumns[0]

    if (!targetCol) return
    const nextNum = activeBoard.nextNumber
    const newCard: BoardCard = {
      id: `card-bot-${Date.now()}`,
      boardId: activeBoard.id,
      columnId: targetCol.id,
      order: Date.now(),
      key: `${activeBoard.keyPrefix}-${nextNum}`,
      title: 'Fix flaky webhook retry backoff in Checkout revamp',
      instruction: 'Auto-filed by DevBot during Project run on ngertiin/checkout-web.',
      priority: 'high',
      projectId: 'proj-checkout',
      assigneeBotId: 'bot-dev',
      reviewerBotId: 'bot-review',
      dependencyIds: [],
      requiredArtifactName: 'webhook-backoff.patch',
      executionState: 'idle',
      stage: 'work',
      workSessionId: null,
      reviewSessionId: null,
      blocker: null,
      reviewFeedback: null,
      summary: null,
      artifacts: [],
      createdAt: 'Just now',
      createdBy: 'DevBot',
      comments: [
        {
          id: `act-bot-${Date.now()}`,
          kind: 'activity',
          authorType: 'bot',
          authorId: 'bot-dev',
          authorName: 'DevBot',
          authorInitials: 'DB',
          authorTone: 'sky',
          body: 'created ticket via board_create_card (Project: Checkout revamp)',
          createdAt: 'Just now',
        },
      ],
    }

    setBoards((prev) =>
      prev.map((b) => (b.id === activeBoard.id ? { ...b, nextNumber: b.nextNumber + 1 } : b)),
    )
    setCards((prev) => [...prev, newCard])
    showToast(`DevBot → board_create_card(${newCard.key})`)
  }

  function simBotSubmitWork() {
    const runningWork = allCardsInBoard.find(
      (c) => c.executionState === 'running' && c.stage === 'work',
    )

    if (!runningWork) {
      showToast('No running work ticket. Start a card or drag one to an autoStart column.')

      return
    }
    const hasReviewer = Boolean(runningWork.reviewerBotId)
    const targetCol = hasReviewer
      ? boardColumns.find((c) => c.category === 'review') ?? boardColumns.find((c) => c.category === 'done')
      : boardColumns.find((c) => c.category === 'done')

    if (!targetCol) return

    const fileName = runningWork.requiredArtifactName ?? `${runningWork.key.toLowerCase()}-output.md`
    const reviewSessionId = hasReviewer
      ? runningWork.reviewSessionId ?? `task-${Math.floor(100 + Math.random() * 900)}`
      : null

    const nextCards = cards.map((c) =>
      c.id === runningWork.id
        ? {
            ...c,
            columnId: targetCol.id,
            stage: hasReviewer ? ('review' as const) : ('work' as const),
            executionState: hasReviewer ? ('running' as const) : ('done' as const),
            reviewSessionId,
            reviewFeedback: null,
            summary: `Published ${fileName} and verified tests on worktree.`,
            artifacts: [{ id: `art-${Date.now()}`, name: fileName, size: '3.1 KB' }],
          }
        : c,
    )

    setCards(nextCards)
    appendActivity(
      runningWork.id,
      `called submit_board_card (${fileName}) → moved to ${targetCol.name}`,
      { name: 'DevBot', initials: 'DB', tone: 'sky', type: 'bot' },
    )
    if (!hasReviewer && targetCol.category === 'done') {
      unlockDependents(runningWork.id, nextCards)
    }
    showToast(
      hasReviewer
        ? `DevBot submitted ${runningWork.key} → ReviewBot reviewing (${reviewSessionId})`
        : `DevBot submitted ${runningWork.key} → Done`,
    )
  }

  function simReviewerDecision(decision: 'approve' | 'request_changes') {
    const reviewingCard = allCardsInBoard.find(
      (c) => c.executionState === 'running' && c.stage === 'review',
    )

    if (!reviewingCard) {
      showToast('No ticket currently in active Review stage.')

      return
    }
    if (decision === 'approve') {
      const doneCol = boardColumns.find((c) => c.category === 'done') ?? boardColumns[boardColumns.length - 1]
      const nextCards = cards.map((c) =>
        c.id === reviewingCard.id
          ? {
              ...c,
              columnId: doneCol.id,
              executionState: 'done' as const,
              reviewFeedback: null,
            }
          : c,
      )

      setCards(nextCards)
      appendActivity(
        reviewingCard.id,
        `approved via review_board_card → moved to ${doneCol.name}`,
        { name: 'ReviewBot', initials: 'RB', tone: 'mint', type: 'bot' },
      )
      unlockDependents(reviewingCard.id, nextCards)
      showToast(`ReviewBot approved ${reviewingCard.key} → ${doneCol.name}`)
    } else {
      const startedCol = boardColumns.find((c) => c.category === 'started') ?? boardColumns[0]

      setCards((prev) =>
        prev.map((c) =>
          c.id === reviewingCard.id
            ? {
                ...c,
                columnId: startedCol.id,
                stage: 'work',
                executionState: 'running',
                reviewFeedback: 'Missing unit test for expired OAuth reset tokens.',
              }
            : c,
        ),
      )
      appendActivity(
        reviewingCard.id,
        `requested changes via review_board_card → returned to ${startedCol.name}`,
        { name: 'ReviewBot', initials: 'RB', tone: 'mint', type: 'bot' },
      )
      showToast(`ReviewBot requested changes on ${reviewingCard.key} → ${startedCol.name}`)
    }
  }

  // Full-Page Ticket Detail View
  if (selectedCard) {
    const idx = boardCards.findIndex((c) => c.id === selectedCard.id)

    return (
      <>
        <BoardTicketDetail
          board={activeBoard}
          allBoards={boards}
          columns={boardColumns}
          allColumns={columns}
          boardCards={allCardsInBoard}
          card={selectedCard}
          cardIndex={idx >= 0 ? idx : 0}
          totalCards={boardCards.length}
          onBack={() => setSelectedCardId(null)}
          onNavigate={(delta) => {
            const next = boardCards[idx + delta]

            if (next) setSelectedCardId(next.id)
          }}
          onSelectCard={(id) => setSelectedCardId(id)}
          onUpdateCard={handleUpdateCard}
          onMoveCardColumn={(cardId, colId) => handleMoveCardColumn(cardId, colId)}
          onMoveCardBoard={handleMoveCardBoard}
          onStartCard={(cardId) => handleStartCard(cardId)}
          onStopCard={handleStopCard}
          onResumeCard={handleResumeCard}
          onDeleteCard={handleDeleteCard}
          onAddComment={handleAddComment}
          onOpenTask={(sessionId, title, kind) => {
            const proj = PROJECTS.find((p) => p.id === selectedCard.projectId)

            setTaskPreview({ sessionId, title, kind, projectName: proj?.name ?? null })
          }}
          onDownloadArtifact={(name) => showToast(`Downloading deliverable "${name}"…`)}
        />
        {toast && <ToastBanner message={toast} />}
        {taskPreview && (
          <TaskPreviewModal preview={taskPreview} onClose={() => setTaskPreview(null)} />
        )}
      </>
    )
  }

  // Kanban Board View
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-surface-canvas text-primary">
      {/* Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-line-control/70 bg-surface-sheet px-4">
        {/* Left: Workspace / Multi-Board Switcher */}
        <div className="relative flex items-center gap-2 text-[13px]">
          <span className="text-tertiary">Northwind</span>
          <span className="text-tertiary">/</span>
          <span className="text-secondary">
            {activeBoard.visibility === 'team' ? 'Team Boards' : 'Private'}
          </span>
          <span className="text-tertiary">/</span>

          <button
            type="button"
            onClick={() => setBoardMenuOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-primary transition-colors hover:bg-state-hover"
          >
            {activeBoard.visibility === 'private' ? (
              <Lock className="h-3.5 w-3.5 text-status-warning" />
            ) : (
              <Users className="h-3.5 w-3.5 text-link" />
            )}
            <span>{activeBoard.name}</span>
            <ChevronDown className="h-3.5 w-3.5 text-tertiary" />
          </button>

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() =>
              setBoards((prev) =>
                prev.map((b) => (b.id === activeBoard.id ? { ...b, starred: !b.starred } : b)),
              )
            }
            className={activeBoard.starred ? 'text-status-warning' : 'text-tertiary'}
            title="Star board"
          >
            <Star className="h-3.5 w-3.5" fill={activeBoard.starred ? 'currentColor' : 'none'} />
          </Button>

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => {
              setEditBoardName(activeBoard.name)
              setEditBoardPrefix(activeBoard.keyPrefix)
              setEditBoardProject(activeBoard.defaultProjectId ?? '')
              setBoardSettingsOpen(true)
            }}
            title="Board settings"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </Button>

          {boardMenuOpen && (
            <div className="absolute left-28 top-full z-40 mt-1.5 w-64 rounded-xl border border-line-control bg-surface-raised p-1.5 shadow-xl">
              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-tertiary">
                Team Boards
              </div>
              {boards
                .filter((b) => b.visibility === 'team')
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setActiveBoardId(b.id)
                      setBoardMenuOpen(false)
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                      b.id === activeBoard.id
                        ? 'bg-state-selected font-medium text-primary'
                        : 'text-secondary hover:bg-state-hover hover:text-primary'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Users className="h-3.5 w-3.5 text-link" />
                      {b.name}
                    </span>
                    <span className="font-mono text-[10.5px] text-tertiary">{b.keyPrefix}</span>
                  </button>
                ))}

              <div className="mt-1.5 border-t border-line-control/70 px-2 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wider text-tertiary">
                Private Boards
              </div>
              {boards
                .filter((b) => b.visibility === 'private')
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setActiveBoardId(b.id)
                      setBoardMenuOpen(false)
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                      b.id === activeBoard.id
                        ? 'bg-state-selected font-medium text-primary'
                        : 'text-secondary hover:bg-state-hover hover:text-primary'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Lock className="h-3.5 w-3.5 text-status-warning" />
                      {b.name}
                    </span>
                    <span className="font-mono text-[10.5px] text-tertiary">{b.keyPrefix}</span>
                  </button>
                ))}

              <button
                type="button"
                onClick={() => {
                  setBoardMenuOpen(false)
                  setNewBoardOpen(true)
                }}
                className="mt-1.5 flex w-full items-center gap-2 border-t border-line-control/70 px-2.5 pb-1.5 pt-2 text-[12.5px] font-medium text-link hover:opacity-85"
              >
                <Plus className="h-3.5 w-3.5" />
                New board
              </button>
            </div>
          )}
        </div>

        {/* Right: Count, Search, Filter, Compact, Theme */}
        <div className="flex items-center gap-2">
          <span className="mr-1 text-[12px] text-tertiary tabular-nums">
            {boardCards.length} {boardCards.length === 1 ? 'ticket' : 'tickets'}
          </span>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-tertiary" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              className="h-8 w-44 rounded-lg border border-line-control bg-surface-sunken pl-8 pr-2.5 text-[12.5px] text-primary outline-none transition-colors placeholder:text-tertiary focus:border-line-active"
            />
          </div>

          <div className="relative">
            <Button
              size="sm"
              variant={activeFilterCount > 0 ? 'secondary' : 'ghost'}
              onClick={() => setFilterOpen((o) => !o)}
            >
              <Filter className="h-3.5 w-3.5" />
              Filter
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-action-primary px-1.5 py-0.5 text-[10px] text-inverse">
                  {activeFilterCount}
                </span>
              )}
            </Button>

            {filterOpen && (
              <div className="absolute right-0 top-full z-40 mt-1.5 w-64 space-y-3 rounded-xl border border-line-control bg-surface-raised p-3 text-[12px] shadow-xl">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-primary">Filter tickets</span>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterProject('all')
                        setFilterBot('all')
                        setFilterExec('all')
                      }}
                      className="text-[11px] text-link hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <label className="block space-y-1">
                  <span className="text-secondary">Project</span>
                  <select
                    value={filterProject}
                    onChange={(e) => setFilterProject(e.target.value)}
                    className="w-full rounded-lg border border-line-control bg-surface-sheet px-2 py-1.5 text-primary outline-none"
                  >
                    <option value="all">All projects</option>
                    <option value="none">No project</option>
                    {PROJECTS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-secondary">Assignee Bot</span>
                  <select
                    value={filterBot}
                    onChange={(e) => setFilterBot(e.target.value)}
                    className="w-full rounded-lg border border-line-control bg-surface-sheet px-2 py-1.5 text-primary outline-none"
                  >
                    <option value="all">All bots</option>
                    <option value="none">Unassigned</option>
                    {BOTS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-secondary">Execution state</span>
                  <select
                    value={filterExec}
                    onChange={(e) => setFilterExec(e.target.value)}
                    className="w-full rounded-lg border border-line-control bg-surface-sheet px-2 py-1.5 text-primary outline-none"
                  >
                    <option value="all">Any state</option>
                    <option value="idle">Idle</option>
                    <option value="waiting_deps">Waiting deps</option>
                    <option value="running">Running</option>
                    <option value="blocked">Blocked</option>
                    <option value="done">Done</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          <Button
            size="sm"
            variant={compact ? 'secondary' : 'ghost'}
            onClick={() => setCompact((c) => !c)}
          >
            <Layers className="h-3.5 w-3.5" />
            Compact
          </Button>

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </header>

      {/* Kanban Canvas */}
      <main className="flex-1 overflow-x-auto overflow-y-hidden p-4">
        <div className="flex h-full items-start gap-3">
          {boardColumns.map((col) => {
            const colCards = boardCards.filter((c) => c.columnId === col.id)
            const isDropTarget = dragOverColId === col.id && dragCardId !== null
            const isColSwapTarget =
              dragOverColHeaderId === col.id && dragColId && dragColId !== col.id

            return (
              <section
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault()
                  if (dragCardId) setDragOverColId(col.id)
                  if (dragColId && dragColId !== col.id) setDragOverColHeaderId(col.id)
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    if (dragOverColId === col.id) setDragOverColId(null)
                    if (dragOverColHeaderId === col.id) setDragOverColHeaderId(null)
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  if (dragColId && dragColId !== col.id) {
                    handleReorderColumn(dragColId, col.id)
                  } else if (dragCardId) {
                    handleMoveCardColumn(dragCardId, col.id, dragOverCardId)
                  }
                  setDragCardId(null)
                  setDragOverColId(null)
                  setDragOverCardId(null)
                  setDragColId(null)
                  setDragOverColHeaderId(null)
                }}
                className={`flex max-h-full w-[316px] shrink-0 flex-col rounded-xl border transition-colors ${
                  isColSwapTarget
                    ? 'border-line-focus bg-surface-sheet'
                    : isDropTarget
                      ? 'border-line-focus/70 bg-surface-sheet'
                      : 'border-line-control/55 bg-surface-sunken'
                }`}
              >
                {/* Column Header (Draggable) */}
                <div
                  draggable
                  onDragStart={() => setDragColId(col.id)}
                  onDragEnd={() => {
                    setDragColId(null)
                    setDragOverColHeaderId(null)
                  }}
                  className="group relative flex cursor-grab items-center justify-between gap-2 px-3 py-2.5 active:cursor-grabbing"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <CategoryIcon category={col.category} />
                    {editingColId === col.id ? (
                      <input
                        autoFocus
                        value={editingColName}
                        onChange={(e) => setEditingColName(e.target.value)}
                        onBlur={() => {
                          const trimmed = editingColName.trim()

                          if (trimmed) {
                            setColumns((prev) =>
                              prev.map((c) => (c.id === col.id ? { ...c, name: trimmed } : c)),
                            )
                          }
                          setEditingColId(null)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                          if (e.key === 'Escape') setEditingColId(null)
                        }}
                        className="w-32 rounded bg-surface-raised px-1.5 py-0.5 text-[13px] font-semibold text-primary outline-none ring-1 ring-line-focus"
                      />
                    ) : (
                      <button
                        type="button"
                        onDoubleClick={() => {
                          setEditingColId(col.id)
                          setEditingColName(col.name)
                        }}
                        className="truncate text-[13px] font-semibold capitalize text-primary"
                        title="Double-click to rename · Drag header to reorder"
                      >
                        {col.name}
                      </button>
                    )}

                    {col.autoStart && (
                      <span
                        title="autoStart ON: dropping an assigned ticket here starts its Bot automatically"
                        className="inline-flex items-center gap-0.5 rounded bg-status-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-status-warning"
                      >
                        <Zap className="h-2.5 w-2.5" />
                        Auto
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <GripHorizontal className="h-3.5 w-3.5 text-tertiary opacity-0 transition-opacity group-hover:opacity-100" />
                    <button
                      type="button"
                      onClick={() => {
                        setQuickAddColId(col.id)
                        setQuickAddTitle('')
                        setQuickAddAssignee('')
                        setQuickAddProject(activeBoard.defaultProjectId ?? '')
                      }}
                      className="rounded p-0.5 text-tertiary opacity-0 transition-all hover:bg-state-hover hover:text-primary group-hover:opacity-100"
                      title={`New ticket in ${col.name}`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenColMenuId((cur) => (cur === col.id ? null : col.id))}
                      className="rounded p-0.5 text-tertiary opacity-0 transition-all hover:bg-state-hover hover:text-primary group-hover:opacity-100"
                      title="Column options"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                    <span className="ml-0.5 flex h-5 min-w-[20px] items-center justify-center rounded bg-surface-raised px-1.5 text-[11px] font-medium text-secondary tabular-nums">
                      {colCards.length}
                    </span>
                  </div>

                  {/* Column Options Popover */}
                  {openColMenuId === col.id && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-2 top-full z-40 mt-1 w-56 rounded-xl border border-line-control bg-surface-raised p-2 text-[12px] shadow-xl"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setEditingColId(col.id)
                          setEditingColName(col.name)
                          setOpenColMenuId(null)
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-primary hover:bg-state-hover"
                      >
                        Rename column
                      </button>

                      <div className="flex items-center justify-between rounded-lg px-2 py-1.5">
                        <span className="flex items-center gap-1.5 text-primary">
                          <Zap className="h-3.5 w-3.5 text-status-warning" />
                          Auto-start Bot
                        </span>
                        <Switch
                          checked={col.autoStart}
                          label="Auto-start Bot"
                          onChange={(next) => {
                            setColumns((prev) =>
                              prev.map((c) => (c.id === col.id ? { ...c, autoStart: next } : c)),
                            )
                            showToast(`${col.name}: autoStart ${next ? 'enabled' : 'disabled'}`)
                          }}
                        />
                      </div>

                      <div className="my-1 border-t border-line-control/70 px-2 pt-2">
                        <div className="mb-1 text-[10.5px] text-tertiary">Category</div>
                        <select
                          value={col.category}
                          onChange={(e) => {
                            setColumns((prev) =>
                              prev.map((c) =>
                                c.id === col.id
                                  ? { ...c, category: e.target.value as ColumnCategory }
                                  : c,
                              ),
                            )
                          }}
                          className="w-full rounded-lg border border-line-control bg-surface-sheet px-2 py-1 text-[12px] text-primary outline-none"
                        >
                          {CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRequestDeleteColumn(col)}
                        className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-status-danger hover:bg-status-danger/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete column
                      </button>
                    </div>
                  )}
                </div>

                {/* Cards List */}
                <div className="flex-1 space-y-2.5 overflow-y-auto px-2 pb-2.5">
                  {colCards.map((card) => {
                    const bot = BOTS.find((b) => b.id === card.assigneeBotId) ?? null
                    const reviewer = BOTS.find((b) => b.id === card.reviewerBotId) ?? null
                    const project = PROJECTS.find((p) => p.id === card.projectId) ?? null
                    const isBeingDragged = dragCardId === card.id
                    const isOverThis = dragOverCardId === card.id && dragCardId !== card.id

                    return (
                      <article
                        key={card.id}
                        draggable
                        onDragStart={(e) => {
                          e.stopPropagation()
                          setDragCardId(card.id)
                        }}
                        onDragOver={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          if (dragCardId && dragCardId !== card.id) {
                            setDragOverColId(col.id)
                            setDragOverCardId(card.id)
                          }
                        }}
                        onDragEnd={() => {
                          setDragCardId(null)
                          setDragOverColId(null)
                          setDragOverCardId(null)
                        }}
                        onClick={() => setSelectedCardId(card.id)}
                        className={`group/card relative cursor-pointer rounded-xl border bg-surface-raised transition-all ${
                          compact ? 'p-2.5' : 'p-3.5'
                        } ${
                          isBeingDragged
                            ? 'scale-[0.98] border-line-focus opacity-45'
                            : isOverThis
                              ? 'border-line-control/70 border-t-2 border-t-line-focus'
                              : 'border-line-control/60 hover:border-line-control hover:bg-surface-sheet'
                        }`}
                      >
                        {/* Title Row */}
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5">
                            <PriorityBars priority={card.priority} />
                          </span>
                          <h3 className="flex-1 text-[13.5px] font-medium leading-snug text-primary">
                            {card.title}
                          </h3>
                        </div>

                        {/* Meta Row: Key · Project · Date */}
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pl-5 text-[11.5px] text-tertiary">
                          <span className="font-mono text-[11px]">{card.key}</span>
                          {project && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 text-secondary">
                                <FolderGit2 className="h-3 w-3" />
                                {project.name}
                              </span>
                            </>
                          )}
                          <span>·</span>
                          <span>{card.createdAt}</span>
                        </div>

                        {/* Ngertiin Metadata Strip (Reviewer / Required file / Dependencies) */}
                        {!compact &&
                          (reviewer || card.requiredArtifactName || card.dependencyIds.length > 0) && (
                            <div className="mt-2 flex flex-wrap items-center gap-2 pl-5 text-[11px] text-tertiary">
                              {reviewer && <span>Reviewer: {reviewer.name}</span>}
                              {card.requiredArtifactName && (
                                <span className="inline-flex items-center gap-1 font-mono text-[10.5px]">
                                  <FileText className="h-3 w-3" />
                                  {card.requiredArtifactName}
                                </span>
                              )}
                              {card.dependencyIds.length > 0 && (
                                <span className="inline-flex items-center gap-1">
                                  <GitBranch className="h-3 w-3" />
                                  {card.dependencyIds.length} prereq
                                </span>
                              )}
                            </div>
                          )}

                        {/* Execution State Strip */}
                        {(card.executionState === 'running' ||
                          card.executionState === 'blocked' ||
                          card.executionState === 'waiting_deps') && (
                          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-line-control/60 bg-surface-sunken px-2.5 py-1.5 text-[11.5px]">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <StatusDot
                                tone={
                                  card.executionState === 'running'
                                    ? 'running'
                                    : card.executionState === 'blocked'
                                      ? 'attention'
                                      : 'warning'
                                }
                                label={card.executionState}
                                className={
                                  card.executionState === 'running' ? 'animate-pulse' : undefined
                                }
                              />
                              <span className="truncate font-medium text-primary">
                                {card.executionState === 'running'
                                  ? card.stage === 'review'
                                    ? `Reviewing · ${card.reviewSessionId}`
                                    : `Running · ${card.workSessionId}`
                                  : card.executionState === 'blocked'
                                    ? 'Blocked — needs input'
                                    : 'Waiting on prerequisites'}
                              </span>
                            </span>

                            {card.executionState === 'running' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleStopCard(card.id)
                                }}
                                className="rounded p-0.5 text-tertiary hover:bg-state-hover hover:text-status-danger"
                                title="Stop Bot"
                              >
                                <Square className="h-2.5 w-2.5 fill-current" />
                              </button>
                            )}

                            {card.executionState === 'blocked' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setResumeModalCard(card)
                                  setResumeModalInfo('')
                                }}
                                className="inline-flex items-center gap-1 rounded bg-surface-raised px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:bg-state-hover"
                              >
                                <RotateCcw className="h-2.5 w-2.5" />
                                Resume
                              </button>
                            )}
                          </div>
                        )}

                        {/* Footer Row */}
                        <div className="mt-3 flex items-center justify-between gap-2 pl-5 text-[11.5px] text-secondary">
                          <div className="flex items-center gap-1.5">
                            <CategoryIcon category={col.category} className="h-3.5 w-3.5" />
                            <span>{col.name}</span>
                          </div>

                          <div className="flex items-center gap-2">
                            {card.executionState === 'idle' && col.category !== 'done' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleStartCard(card.id)
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-surface-sunken px-1.5 py-0.5 text-[10.5px] font-medium text-primary opacity-0 transition-opacity hover:bg-state-hover group-hover/card:opacity-100"
                                title="Start Bot execution"
                              >
                                <Play className="h-2.5 w-2.5 fill-current" />
                                Start
                              </button>
                            )}

                            {card.artifacts.length > 0 && (
                              <span
                                title={`${card.artifacts.length} deliverable(s)`}
                                className="inline-flex items-center gap-1 text-[11px] text-link"
                              >
                                <FileText className="h-3 w-3" />
                                {card.artifacts.length}
                              </span>
                            )}

                            {bot ? (
                              <AvatarCircle
                                initials={bot.initials}
                                tone={bot.avatarTone}
                                size="sm"
                                title={`Assignee: ${bot.name}`}
                              />
                            ) : (
                              <span
                                title="Unassigned"
                                className="flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-line-control text-[9px] text-tertiary"
                              >
                                ?
                              </span>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}

                  {/* Inline Quick-Add Card */}
                  {quickAddColId === col.id && (
                    <div className="rounded-xl border border-line-focus bg-surface-raised p-3 shadow-lg">
                      <input
                        autoFocus
                        value={quickAddTitle}
                        onChange={(e) => setQuickAddTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCreateCard(col.id)
                          if (e.key === 'Escape') setQuickAddColId(null)
                        }}
                        placeholder="Ticket title..."
                        className="w-full bg-transparent text-[13px] font-medium text-primary outline-none placeholder:text-tertiary"
                      />
                      <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11.5px]">
                        <select
                          value={quickAddAssignee}
                          onChange={(e) => setQuickAddAssignee(e.target.value)}
                          className="rounded-lg border border-line-control bg-surface-sheet px-2 py-1 text-primary outline-none"
                        >
                          <option value="">Unassigned</option>
                          {BOTS.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={quickAddProject}
                          onChange={(e) => setQuickAddProject(e.target.value)}
                          className="rounded-lg border border-line-control bg-surface-sheet px-2 py-1 text-primary outline-none"
                        >
                          <option value="">No project</option>
                          {PROJECTS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="mt-2.5 flex items-center justify-end gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => setQuickAddColId(null)}>
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={!quickAddTitle.trim()}
                          onClick={() => handleCreateCard(col.id)}
                        >
                          Create
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )
          })}

          {/* + Add Column */}
          <div className="w-[276px] shrink-0">
            {addingColumn ? (
              <div className="space-y-2.5 rounded-xl border border-line-control bg-surface-raised p-3">
                <input
                  autoFocus
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddColumn()
                    if (e.key === 'Escape') setAddingColumn(false)
                  }}
                  placeholder="Column name (e.g. QA Staging)"
                  className="w-full rounded-lg border border-line-control bg-surface-sheet px-2.5 py-1.5 text-[12.5px] text-primary outline-none placeholder:text-tertiary focus:border-line-active"
                />
                <select
                  value={newColCategory}
                  onChange={(e) => setNewColCategory(e.target.value as ColumnCategory)}
                  className="w-full rounded-lg border border-line-control bg-surface-sheet px-2 py-1.5 text-[12px] text-primary outline-none"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      Category: {opt.label}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between pt-0.5 text-[12px] text-secondary">
                  <span className="inline-flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-status-warning" />
                    Auto-start Bot
                  </span>
                  <Switch
                    checked={newColAutoStart}
                    label="Auto-start Bot"
                    onChange={setNewColAutoStart}
                  />
                </div>
                <div className="flex justify-end gap-1.5 pt-1">
                  <Button size="sm" variant="ghost" onClick={() => setAddingColumn(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!newColName.trim()}
                    onClick={handleAddColumn}
                  >
                    Add column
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
                Add column
              </button>
            )}
          </div>
        </div>
      </main>

      {/* 3-Tier Agent Tool Simulator */}
      <div className="fixed bottom-4 right-4 z-30">
        {simOpen ? (
          <div className="w-72 rounded-xl border border-line-control bg-surface-raised/95 p-3 text-[12px] shadow-xl backdrop-blur">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                <Sparkles className="h-3.5 w-3.5 text-link" />
                Agent Tool Simulator
              </span>
              <Button size="icon-sm" variant="ghost" onClick={() => setSimOpen(false)}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={simChiefAddColumn}
                className="flex w-full items-center gap-2 rounded-lg border border-line-control/70 bg-surface-sheet px-2.5 py-1.5 text-left text-primary hover:bg-state-hover"
              >
                <Bot className="h-3.5 w-3.5 text-link" />
                Chief: Add &ldquo;QA Staging&rdquo; column
              </button>
              <button
                type="button"
                onClick={simBotCreateTicket}
                className="flex w-full items-center gap-2 rounded-lg border border-line-control/70 bg-surface-sheet px-2.5 py-1.5 text-left text-primary hover:bg-state-hover"
              >
                <Bot className="h-3.5 w-3.5 text-status-success" />
                DevBot: Create ticket (Project)
              </button>
              <button
                type="button"
                onClick={simBotSubmitWork}
                className="flex w-full items-center gap-2 rounded-lg border border-line-control/70 bg-surface-sheet px-2.5 py-1.5 text-left text-primary hover:bg-state-hover"
              >
                <Check className="h-3.5 w-3.5 text-status-success" />
                DevBot: Submit running work
              </button>
              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => simReviewerDecision('approve')}
                  className="rounded-lg border border-line-control/70 bg-surface-sheet px-2 py-1.5 text-center text-[11.5px] font-medium text-status-success hover:bg-state-hover"
                >
                  Review: Approve
                </button>
                <button
                  type="button"
                  onClick={() => simReviewerDecision('request_changes')}
                  className="rounded-lg border border-line-control/70 bg-surface-sheet px-2 py-1.5 text-center text-[11.5px] font-medium text-status-warning hover:bg-state-hover"
                >
                  Review: Changes
                </button>
              </div>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setSimOpen(true)}>
            <Sparkles className="h-3.5 w-3.5 text-link" />
            Agent Simulator
          </Button>
        )}
      </div>

      {/* Create New Board Dialog */}
      {newBoardOpen && (
        <ModalShell title="New board" onClose={() => setNewBoardOpen(false)}>
          <div className="space-y-3 text-[12.5px]">
            <label className="block space-y-1">
              <span className="text-secondary">Board name</span>
              <input
                autoFocus
                value={newBoardName}
                onChange={(e) => setNewBoardName(e.target.value)}
                placeholder="e.g. Q3 Launch, Personal Backlog"
                className="w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-primary outline-none focus:border-line-active"
              />
            </label>

            <div className="space-y-1">
              <span className="text-secondary">Visibility</span>
              <div className="grid grid-cols-2 gap-2">
                {(['team', 'private'] as const).map((vis) => (
                  <button
                    key={vis}
                    type="button"
                    onClick={() => setNewBoardVisibility(vis)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                      newBoardVisibility === vis
                        ? 'border-line-focus bg-state-selected text-primary'
                        : 'border-line-control bg-surface-sheet text-secondary hover:bg-state-hover'
                    }`}
                  >
                    {vis === 'team' ? (
                      <Users className="h-4 w-4 text-link" />
                    ) : (
                      <Lock className="h-4 w-4 text-status-warning" />
                    )}
                    <div>
                      <div className="font-medium capitalize text-primary">{vis}</div>
                      <div className="text-[10.5px] text-tertiary">
                        {vis === 'team' ? 'Shared with Team' : 'Only visible to you'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-secondary">Default Project (optional)</span>
              <select
                value={newBoardProject}
                onChange={(e) => setNewBoardProject(e.target.value)}
                className="w-full rounded-lg border border-line-control bg-surface-sheet px-2.5 py-2 text-primary outline-none"
              >
                <option value="">None (multi-project)</option>
                {PROJECTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setNewBoardOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!newBoardName.trim()}
              onClick={handleCreateBoard}
            >
              Create board
            </Button>
          </div>
        </ModalShell>
      )}

      {/* Board Settings Dialog */}
      {boardSettingsOpen && (
        <ModalShell title="Board settings" onClose={() => setBoardSettingsOpen(false)}>
          <div className="space-y-3 text-[12.5px]">
            <label className="block space-y-1">
              <span className="text-secondary">Board name</span>
              <input
                value={editBoardName}
                onChange={(e) => setEditBoardName(e.target.value)}
                className="w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-primary outline-none focus:border-line-active"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-secondary">Ticket key prefix</span>
              <input
                value={editBoardPrefix}
                onChange={(e) => setEditBoardPrefix(e.target.value.toUpperCase())}
                maxLength={6}
                className="w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 font-mono text-primary outline-none focus:border-line-active"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-secondary">Default Project</span>
              <select
                value={editBoardProject}
                onChange={(e) => setEditBoardProject(e.target.value)}
                className="w-full rounded-lg border border-line-control bg-surface-sheet px-2.5 py-2 text-primary outline-none"
              >
                <option value="">None (multi-project)</option>
                {PROJECTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setBoardSettingsOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveBoardSettings}>
              Save changes
            </Button>
          </div>
        </ModalShell>
      )}

      {/* Resume Blocked Card Dialog */}
      {resumeModalCard && (
        <ModalShell title={`Resume ${resumeModalCard.key}`} onClose={() => setResumeModalCard(null)}>
          <p className="text-[12.5px] text-secondary">{resumeModalCard.blocker}</p>
          <label className="mt-3 block space-y-1 text-[12.5px]">
            <span className="text-secondary">Additional information (optional)</span>
            <textarea
              autoFocus
              value={resumeModalInfo}
              onChange={(e) => setResumeModalInfo(e.target.value)}
              rows={3}
              placeholder="Provide context or credentials note for the Bot..."
              className="w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-primary outline-none focus:border-line-active"
            />
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setResumeModalCard(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                handleResumeCard(resumeModalCard.id, resumeModalInfo.trim())
                setResumeModalCard(null)
              }}
            >
              Resume card
            </Button>
          </div>
        </ModalShell>
      )}

      {/* Delete Column Migration Dialog */}
      {deleteColModal && (
        <ModalShell
          title={`Delete "${deleteColModal.col.name}"?`}
          onClose={() => setDeleteColModal(null)}
        >
          <p className="text-[12.5px] text-secondary">
            Choose where to move existing tickets from this column:
          </p>
          <select
            value={deleteColModal.targetColId}
            onChange={(e) =>
              setDeleteColModal({ ...deleteColModal, targetColId: e.target.value })
            }
            className="mt-3 w-full rounded-lg border border-line-control bg-surface-sheet px-2.5 py-2 text-[12.5px] text-primary outline-none"
          >
            {boardColumns
              .filter((c) => c.id !== deleteColModal.col.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  Move tickets to {c.name}
                </option>
              ))}
          </select>
          <div className="mt-5 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDeleteColModal(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="destructive" onClick={confirmDeleteColumn}>
              Move &amp; delete
            </Button>
          </div>
        </ModalShell>
      )}

      {toast && <ToastBanner message={toast} />}
    </div>
  )
}

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-line-control bg-surface-raised p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-3 text-[15px] font-semibold text-primary">{title}</h2>
        {children}
      </div>
    </div>
  )
}

function ToastBanner({ message }: { message: string }) {
  return (
    <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-line-control bg-surface-raised px-4 py-2 text-[12.5px] text-primary shadow-xl">
      {message}
    </div>
  )
}

function TaskPreviewModal({
  preview,
  onClose,
}: {
  preview: { sessionId: string; title: string; kind: 'work' | 'review'; projectName: string | null }
  onClose: () => void
}) {
  return (
    <ModalShell
      title={preview.kind === 'review' ? 'Linked Review Task' : 'Linked Work Task'}
      onClose={onClose}
    >
      <div className="space-y-2 text-[12.5px]">
        <div className="flex items-center gap-2 font-mono text-[12px] text-link">
          <span>{preview.sessionId}</span>
          {preview.projectName && (
            <span className="rounded bg-surface-sunken px-1.5 py-0.5 font-sans text-[11px] text-secondary">
              Project: {preview.projectName}
            </span>
          )}
        </div>
        <div className="font-medium text-primary">{preview.title}</div>
        <p className="leading-relaxed text-secondary">
          In the real app, this opens the bound Ngertiin Task conversation (with owner-scoped
          transcript privacy respected on Team boards).
        </p>
      </div>
      <div className="mt-4 flex justify-end">
        <Button size="sm" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </ModalShell>
  )
}

createRoot(document.getElementById('root')!).render(<BoardPrototypeApp />)
