import { FolderGit2, Lock, Trash2, Users } from 'lucide-react'
import { AvatarCircle, CategoryIcon, PriorityBars } from './icons'
import { BOTS, PROJECTS } from './types'
import type { TicketPriority } from './types'

import type { GalleryTicketModel } from './useGalleryTicket.ts'

const PRIORITIES: { value: TicketPriority; label: string }[] = [
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High priority' },
  { value: 'medium', label: 'Medium priority' },
  { value: 'low', label: 'Low priority' },
  { value: 'none', label: 'No priority' },
]

export function TicketDetails({ ticket }: { ticket: GalleryTicketModel }) {
  const {
    board,
    allBoards,
    columns,
    allColumns,
    card,
    onUpdateCard,
    onMoveCardColumn,
    onMoveCardBoard,
    onDeleteCard,
    artifactDraft,
    setArtifactDraft,
    moveBoardOpen,
    setMoveBoardOpen,
    currentCol,
    assignee,
    reviewer,
    project,
  } = ticket

  return (
    <>
      {/* Details Card */}
      <div className="rounded-xl border border-line-control/70 bg-surface-raised p-4">
        <h3 className="mb-3.5 text-[12px] font-semibold text-tertiary">Details</h3>

        <div className="space-y-3 text-[13px]">
          {/* Status / Column */}
          <div className="grid grid-cols-[96px_1fr] items-center gap-2">
            <span className="text-secondary">Column</span>
            <div className="flex items-center gap-1.5">
              <CategoryIcon category={currentCol.category} className="h-3.5 w-3.5 shrink-0" />
              <select
                value={card.columnId}
                onChange={(e) => onMoveCardColumn(card.id, e.target.value)}
                className="w-full cursor-pointer rounded bg-transparent py-0.5 font-medium text-primary outline-none hover:bg-state-hover"
              >
                {columns.map((col) => (
                  <option key={col.id} value={col.id} className="bg-surface-raised text-primary">
                    {col.name} {col.autoStart ? '⚡' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Priority */}
          <div className="grid grid-cols-[96px_1fr] items-center gap-2">
            <span className="text-secondary">Priority</span>
            <div className="flex items-center gap-2">
              <PriorityBars priority={card.priority} />
              <select
                value={card.priority}
                onChange={(e) =>
                  onUpdateCard(
                    card.id,
                    { priority: e.target.value as TicketPriority },
                    `set priority to ${e.target.value}`,
                  )
                }
                className="w-full cursor-pointer rounded bg-transparent py-0.5 text-primary outline-none hover:bg-state-hover"
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value} className="bg-surface-raised text-primary">
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Assignee Bot */}
          <div className="grid grid-cols-[96px_1fr] items-center gap-2">
            <span className="text-secondary">Assignee</span>
            <div className="flex items-center gap-2">
              {assignee ? (
                <AvatarCircle initials={assignee.initials} tone={assignee.avatarTone} size="xs" />
              ) : (
                <span className="h-4 w-4 shrink-0 rounded-full border border-dashed border-line-control" />
              )}
              <select
                value={card.assigneeBotId ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value || null
                  const nextBot = BOTS.find((b) => b.id === nextId)

                  onUpdateCard(
                    card.id,
                    { assigneeBotId: nextId },
                    nextBot ? `assigned to ${nextBot.name}` : 'removed assignee',
                  )
                }}
                className="w-full cursor-pointer rounded bg-transparent py-0.5 text-primary outline-none hover:bg-state-hover"
              >
                <option value="" className="bg-surface-raised text-primary">
                  Unassigned
                </option>
                {BOTS.map((b) => (
                  <option key={b.id} value={b.id} className="bg-surface-raised text-primary">
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Reviewer Bot */}
          <div className="grid grid-cols-[96px_1fr] items-center gap-2">
            <span className="text-secondary">Reviewer</span>
            <div className="flex items-center gap-2">
              {reviewer ? (
                <AvatarCircle initials={reviewer.initials} tone={reviewer.avatarTone} size="xs" />
              ) : (
                <span className="h-4 w-4 shrink-0 rounded-full border border-dashed border-line-control" />
              )}
              <select
                value={card.reviewerBotId ?? ''}
                onChange={(e) => onUpdateCard(card.id, { reviewerBotId: e.target.value || null })}
                className="w-full cursor-pointer rounded bg-transparent py-0.5 text-primary outline-none hover:bg-state-hover"
              >
                <option value="" className="bg-surface-raised text-primary">
                  None
                </option>
                {BOTS.filter((b) => b.id !== card.assigneeBotId).map((b) => (
                  <option key={b.id} value={b.id} className="bg-surface-raised text-primary">
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Project */}
          <div className="grid grid-cols-[96px_1fr] items-center gap-2">
            <span className="text-secondary">Project</span>
            <div className="flex items-center gap-1.5">
              <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-tertiary" />
              <select
                value={card.projectId ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value || null
                  const nextProj = PROJECTS.find((p) => p.id === nextId)

                  onUpdateCard(
                    card.id,
                    { projectId: nextId },
                    nextProj ? `linked project ${nextProj.name}` : 'unlinked project',
                  )
                }}
                className="w-full cursor-pointer rounded bg-transparent py-0.5 text-primary outline-none hover:bg-state-hover"
              >
                <option value="" className="bg-surface-raised text-primary">
                  No project
                </option>
                {PROJECTS.map((p) => (
                  <option key={p.id} value={p.id} className="bg-surface-raised text-primary">
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {project && (
            <div className="pl-[104px] font-mono text-[11px] text-tertiary">{project.repo}</div>
          )}

          {/* Required Artifact Filename */}
          <div className="grid grid-cols-[96px_1fr] items-center gap-2">
            <span className="text-secondary">Required file</span>
            <input
              value={artifactDraft}
              onChange={(e) => setArtifactDraft(e.target.value)}
              onBlur={() => {
                const trimmed = artifactDraft.trim() || null

                if (trimmed !== card.requiredArtifactName) {
                  onUpdateCard(card.id, { requiredArtifactName: trimmed })
                }
              }}
              placeholder="Optional filename"
              className="w-full rounded bg-transparent px-1 py-0.5 font-mono text-[12px] text-primary outline-none placeholder:font-sans placeholder:text-tertiary hover:bg-state-hover focus:bg-surface-sunken"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="mt-5 flex items-center justify-between border-t border-line-control/70 pt-3.5 text-[11.5px] text-tertiary">
          <span>
            #{card.key} · {card.createdAt}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMoveBoardOpen((o) => !o)}
              className="rounded px-1.5 py-0.5 text-secondary hover:bg-state-hover hover:text-primary"
            >
              Move board
            </button>
            <button
              type="button"
              onClick={() => onDeleteCard(card.id)}
              className="rounded p-1 text-tertiary hover:bg-status-danger/15 hover:text-status-danger"
              title="Delete ticket"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {moveBoardOpen && (
          <div className="mt-3 rounded-lg border border-line-control bg-surface-sunken p-2.5 text-[12px]">
            <div className="mb-1.5 font-medium text-secondary">Move to another board</div>
            <div className="space-y-1">
              {allBoards
                .filter((b) => b.id !== board.id)
                .map((targetBoard) => {
                  const firstCol = allColumns.find((c) => c.boardId === targetBoard.id)

                  if (!firstCol) return null

                  return (
                    <button
                      key={targetBoard.id}
                      type="button"
                      onClick={() => {
                        onMoveCardBoard(card.id, targetBoard.id, firstCol.id)
                        setMoveBoardOpen(false)
                      }}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-primary hover:bg-state-hover"
                    >
                      <span className="flex items-center gap-1.5">
                        {targetBoard.visibility === 'private' ? (
                          <Lock className="h-3 w-3 text-tertiary" />
                        ) : (
                          <Users className="h-3 w-3 text-tertiary" />
                        )}
                        {targetBoard.name}
                      </span>
                      <span className="text-[10.5px] uppercase text-tertiary">
                        {targetBoard.visibility}
                      </span>
                    </button>
                  )
                })}
            </div>
          </div>
        )}
      </div>
    </>
  )
}
