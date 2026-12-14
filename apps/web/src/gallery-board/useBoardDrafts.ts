import { useEffect, useMemo, useState } from 'react'
import { INITIAL_BOARDS, INITIAL_CARDS, INITIAL_COLUMNS } from './types'
import type { Board, BoardCard, BoardColumn, BoardVisibility, ColumnCategory } from './types'

export function useBoardDrafts() {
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

  return {
    theme,
    setTheme,
    boards,
    setBoards,
    columns,
    setColumns,
    cards,
    setCards,
    activeBoardId,
    setActiveBoardId,
    selectedCardId,
    setSelectedCardId,
    search,
    setSearch,
    compact,
    setCompact,
    filterOpen,
    setFilterOpen,
    filterProject,
    setFilterProject,
    filterBot,
    setFilterBot,
    filterExec,
    setFilterExec,
    boardMenuOpen,
    setBoardMenuOpen,
    newBoardOpen,
    setNewBoardOpen,
    newBoardName,
    setNewBoardName,
    newBoardVisibility,
    setNewBoardVisibility,
    newBoardProject,
    setNewBoardProject,
    boardSettingsOpen,
    setBoardSettingsOpen,
    editBoardName,
    setEditBoardName,
    editBoardPrefix,
    setEditBoardPrefix,
    editBoardProject,
    setEditBoardProject,
    openColMenuId,
    setOpenColMenuId,
    editingColId,
    setEditingColId,
    editingColName,
    setEditingColName,
    addingColumn,
    setAddingColumn,
    newColName,
    setNewColName,
    newColCategory,
    setNewColCategory,
    newColAutoStart,
    setNewColAutoStart,
    deleteColModal,
    setDeleteColModal,
    resumeModalCard,
    setResumeModalCard,
    resumeModalInfo,
    setResumeModalInfo,
    quickAddColId,
    setQuickAddColId,
    quickAddTitle,
    setQuickAddTitle,
    quickAddAssignee,
    setQuickAddAssignee,
    quickAddProject,
    setQuickAddProject,
    dragCardId,
    setDragCardId,
    dragOverColId,
    setDragOverColId,
    dragOverCardId,
    setDragOverCardId,
    dragColId,
    setDragColId,
    dragOverColHeaderId,
    setDragOverColHeaderId,
    toast,
    setToast,
    taskPreview,
    setTaskPreview,
    simOpen,
    setSimOpen,
  }
}

export function useBoardSelection(drafts: ReturnType<typeof useBoardDrafts>) {
  const {
    theme,
    boards,
    columns,
    cards,
    activeBoardId,
    selectedCardId,
    setSelectedCardId,
    search,
    filterProject,
    filterBot,
    filterExec,
    toast,
    setToast,
  } = drafts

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
    () => columns.filter((c) => c.boardId === activeBoard.id).sort((a, b) => a.order - b.order),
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

  const selectedCard = selectedCardId ? (cards.find((c) => c.id === selectedCardId) ?? null) : null
  const activeFilterCount =
    (filterProject !== 'all' ? 1 : 0) +
    (filterBot !== 'all' ? 1 : 0) +
    (filterExec !== 'all' ? 1 : 0)

  return {
    showToast,
    activeBoard,
    boardColumns,
    allCardsInBoard,
    boardCards,
    selectedCard,
    activeFilterCount,
  }
}
