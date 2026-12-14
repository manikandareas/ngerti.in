import { GripHorizontal, MoreHorizontal, Plus, Trash2, Zap } from 'lucide-react'
import { Switch } from '../components/ui/Switch'
import { CategoryIcon } from './icons'
import type { BoardCard, BoardColumn, ColumnCategory } from './types'

import type { GalleryBoardModel } from './useGalleryBoard.ts'
import { CATEGORY_OPTIONS } from './categories.ts'

export function ColumnHeader({
  model,
  col,
  colCards,
}: {
  model: GalleryBoardModel
  col: BoardColumn
  colCards: BoardCard[]
}) {
  const {
    setColumns,
    openColMenuId,
    setOpenColMenuId,
    editingColId,
    setEditingColId,
    editingColName,
    setEditingColName,
    setQuickAddColId,
    setQuickAddTitle,
    setQuickAddAssignee,
    setQuickAddProject,
    setDragColId,
    setDragOverColHeaderId,
    showToast,
    activeBoard,
    handleRequestDeleteColumn,
  } = model

  return (
    <>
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
                      c.id === col.id ? { ...c, category: e.target.value as ColumnCategory } : c,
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
    </>
  )
}
