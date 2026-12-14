import type { Board, BoardColumn } from './types'

import { useBoardDrafts, useBoardSelection } from './useBoardDrafts.ts'

export function columnActions(
  drafts: ReturnType<typeof useBoardDrafts>,
  selection: ReturnType<typeof useBoardSelection>,
) {
  const {
    setBoards,
    setColumns,
    cards,
    setCards,
    setActiveBoardId,
    setNewBoardOpen,
    newBoardName,
    setNewBoardName,
    newBoardVisibility,
    newBoardProject,
    setNewBoardProject,
    setBoardSettingsOpen,
    editBoardName,
    editBoardPrefix,
    editBoardProject,
    setOpenColMenuId,
    setAddingColumn,
    newColName,
    setNewColName,
    newColCategory,
    setNewColCategory,
    newColAutoStart,
    setNewColAutoStart,
    deleteColModal,
    setDeleteColModal,
  } = drafts
  const { showToast, activeBoard, boardColumns } = selection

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
      {
        id: `col-${id}-1`,
        boardId: id,
        name: 'Todo',
        category: 'unstarted',
        order: 1000,
        autoStart: false,
      },
      {
        id: `col-${id}-2`,
        boardId: id,
        name: 'In Progress',
        category: 'started',
        order: 2000,
        autoStart: true,
      },
      {
        id: `col-${id}-3`,
        boardId: id,
        name: 'Done',
        category: 'done',
        order: 3000,
        autoStart: false,
      },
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
    const prefix = editBoardPrefix
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6)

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

  return {
    handleAddColumn,
    handleReorderColumn,
    handleRequestDeleteColumn,
    confirmDeleteColumn,
    handleCreateBoard,
    handleSaveBoardSettings,
  }
}
