import { Lock, Users } from 'lucide-react'
import { Button } from '../components/ui/button'
import { PROJECTS } from './types'

import type { GalleryBoardModel } from './useGalleryBoard.ts'
import { ModalShell } from './BoardOverlays'

export function BoardDialogs({ model }: { model: GalleryBoardModel }) {
  const {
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
    deleteColModal,
    setDeleteColModal,
    resumeModalCard,
    setResumeModalCard,
    resumeModalInfo,
    setResumeModalInfo,
    boardColumns,
    handleResumeCard,
    confirmDeleteColumn,
    handleCreateBoard,
    handleSaveBoardSettings,
  } = model

  return (
    <>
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
        <ModalShell
          title={`Resume ${resumeModalCard.key}`}
          onClose={() => setResumeModalCard(null)}
        >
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
            onChange={(e) => setDeleteColModal({ ...deleteColModal, targetColId: e.target.value })}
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
    </>
  )
}
