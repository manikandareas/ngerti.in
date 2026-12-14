import { FileText, FolderGit2, GitBranch, Play, RotateCcw, Square } from 'lucide-react'
import { Button } from '../components/ui/button'
import { StatusDot } from '../components/ui/status-dot'
import { AvatarCircle, CategoryIcon, PriorityBars } from './icons'
import { BOTS, PROJECTS } from './types'
import type { BoardCard, BoardColumn } from './types'

import type { GalleryBoardModel } from './useGalleryBoard.ts'

export function ColumnCards({
  model,
  col,
  colCards,
}: {
  model: GalleryBoardModel
  col: BoardColumn
  colCards: BoardCard[]
}) {
  const {
    setSelectedCardId,
    compact,
    setResumeModalCard,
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
    setDragOverColId,
    dragOverCardId,
    setDragOverCardId,
    handleStartCard,
    handleStopCard,
    handleCreateCard,
  } = model
  return (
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
                    className={card.executionState === 'running' ? 'animate-pulse' : undefined}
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
  )
}
