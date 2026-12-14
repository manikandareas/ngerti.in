import { Plus, Zap } from 'lucide-react'
import { Button } from '../components/ui/button'
import { Switch } from '../components/ui/Switch'
import type { ColumnCategory } from './types'

import type { GalleryBoardModel } from './useGalleryBoard.ts'
import { ColumnHeader } from './ColumnHeader'
import { ColumnCards } from './ColumnCards'
import { CATEGORY_OPTIONS } from './categories.ts'

export function BoardCanvas({ model }: { model: GalleryBoardModel }) {
  const {
    addingColumn,
    setAddingColumn,
    newColName,
    setNewColName,
    newColCategory,
    setNewColCategory,
    newColAutoStart,
    setNewColAutoStart,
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
    boardColumns,
    boardCards,
    handleMoveCardColumn,
    handleAddColumn,
    handleReorderColumn,
  } = model

  return (
    <>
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
                <ColumnHeader model={model} col={col} colCards={colCards} />

                <ColumnCards model={model} col={col} colCards={colCards} />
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
    </>
  )
}
