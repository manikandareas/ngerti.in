import { Download, FileText, GitBranch, Plus, X } from 'lucide-react'
import { Button } from '../components/ui/button'
import { CategoryIcon } from './icons'

import type { GalleryTicketModel } from './useGalleryTicket.ts'

export function TicketDescription({ ticket }: { ticket: GalleryTicketModel }) {
  const {
    columns,
    card,
    onSelectCard,
    onUpdateCard,
    onResumeCard,
    onDownloadArtifact,
    titleDraft,
    setTitleDraft,
    instDraft,
    setInstDraft,
    resumeInfo,
    setResumeInfo,
    showResumeBox,
    setShowResumeBox,
    depMenuOpen,
    setDepMenuOpen,
    dependencies,
    availableDeps,
  } = ticket

  return (
    <>
      <input
        value={titleDraft}
        onChange={(e) => setTitleDraft(e.target.value)}
        onBlur={() => {
          const trimmed = titleDraft.trim()

          if (trimmed && trimmed !== card.title) {
            onUpdateCard(card.id, { title: trimmed }, 'updated the title')
          } else {
            setTitleDraft(card.title)
          }
        }}
        className="w-full bg-transparent text-[22px] font-semibold tracking-tight text-primary outline-none placeholder:text-tertiary"
        placeholder="Ticket title"
      />

      <textarea
        value={instDraft}
        onChange={(e) => setInstDraft(e.target.value)}
        onBlur={() => {
          if (instDraft !== card.instruction) {
            onUpdateCard(card.id, { instruction: instDraft }, 'updated instructions')
          }
        }}
        rows={3}
        className="mt-3 w-full resize-none bg-transparent text-[14px] leading-relaxed text-secondary outline-none placeholder:text-tertiary"
        placeholder="Write instructions for the assigned Bot and team..."
      />

      {/* Blocker Callout + Inline Resume with Context */}
      {card.blocker && (
        <div className="mt-4 rounded-xl border border-status-attention/35 bg-status-attention/10 p-3.5 text-[13px]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold text-status-attention">Blocked — needs your input</div>
              <p className="mt-1 text-primary">{card.blocker}</p>
            </div>
            {!showResumeBox && (
              <Button size="sm" variant="secondary" onClick={() => setShowResumeBox(true)}>
                Provide info &amp; resume
              </Button>
            )}
          </div>
          {showResumeBox && (
            <div className="mt-3 space-y-2 border-t border-status-attention/20 pt-3">
              <textarea
                autoFocus
                value={resumeInfo}
                onChange={(e) => setResumeInfo(e.target.value)}
                rows={2}
                placeholder="Additional information or unblock instructions for the Bot..."
                className="w-full rounded-lg border border-line-control bg-surface-sheet px-2.5 py-2 text-[13px] text-primary outline-none focus:border-line-active"
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setShowResumeBox(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    onResumeCard(card.id, resumeInfo.trim())
                    setResumeInfo('')
                    setShowResumeBox(false)
                  }}
                >
                  Resume card
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Review Feedback Callout */}
      {card.reviewFeedback && (
        <div className="mt-4 rounded-xl border border-status-warning/35 bg-status-warning/10 p-3.5 text-[13px]">
          <div className="font-semibold text-status-warning">Reviewer requested changes</div>
          <p className="mt-1 text-primary">{card.reviewFeedback}</p>
        </div>
      )}

      {/* Summary & Deliverables */}
      {(card.summary || card.artifacts.length > 0) && (
        <div className="mt-6 border-t border-line-control/60 pt-5">
          <h2 className="text-[13px] font-semibold text-primary">Deliverables</h2>
          {card.summary && (
            <p className="mt-2 text-[13.5px] leading-relaxed text-secondary">{card.summary}</p>
          )}
          {card.artifacts.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {card.artifacts.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onDownloadArtifact(file.name)}
                  className="inline-flex items-center gap-2 rounded-lg border border-line-control bg-surface-raised px-3 py-1.5 text-[12.5px] text-primary transition-colors hover:bg-state-hover"
                >
                  <FileText className="h-3.5 w-3.5 text-link" />
                  <span className="font-mono text-[12px]">{file.name}</span>
                  <span className="text-[11px] text-tertiary">{file.size}</span>
                  <Download className="h-3.5 w-3.5 text-tertiary" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Prerequisites / Dependencies */}
      <div className="mt-6 border-t border-line-control/60 pt-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-primary">
            <GitBranch className="h-3.5 w-3.5 text-tertiary" />
            <span>Prerequisites</span>
            {dependencies.length > 0 && (
              <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-[11px] font-medium text-secondary tabular-nums">
                {dependencies.length}
              </span>
            )}
          </div>
          <div className="relative">
            <Button
              size="sm"
              variant="ghost"
              disabled={!availableDeps.length}
              onClick={() => setDepMenuOpen((o) => !o)}
            >
              <Plus className="h-3.5 w-3.5" />
              Add prerequisite
            </Button>
            {depMenuOpen && (
              <div className="absolute right-0 top-full z-30 mt-1 max-h-52 w-64 overflow-y-auto rounded-xl border border-line-control bg-surface-raised p-1 shadow-xl">
                {availableDeps.map((dep) => (
                  <button
                    key={dep.id}
                    type="button"
                    onClick={() => {
                      onUpdateCard(
                        card.id,
                        { dependencyIds: [...card.dependencyIds, dep.id] },
                        `added prerequisite ${dep.key}`,
                      )
                      setDepMenuOpen(false)
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-primary hover:bg-state-hover"
                  >
                    <span className="font-mono text-[11px] text-tertiary">{dep.key}</span>
                    <span className="truncate">{dep.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {dependencies.length > 0 ? (
          <div className="mt-2.5 space-y-1.5">
            {dependencies.map((dep) => {
              const depCol = columns.find((c) => c.id === dep.columnId)

              return (
                <div
                  key={dep.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line-control/70 bg-surface-raised px-3 py-2 text-[13px]"
                >
                  <button
                    type="button"
                    onClick={() => onSelectCard(dep.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-link"
                  >
                    <CategoryIcon category={depCol?.category ?? 'unstarted'} />
                    <span className="font-mono text-[11.5px] text-tertiary">{dep.key}</span>
                    <span className="truncate font-medium">{dep.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCard(
                        card.id,
                        { dependencyIds: card.dependencyIds.filter((id) => id !== dep.id) },
                        `removed prerequisite ${dep.key}`,
                      )
                    }
                    className="rounded p-1 text-tertiary hover:bg-state-hover hover:text-primary"
                    title="Remove prerequisite"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="mt-1.5 text-[12.5px] text-tertiary">
            No prerequisites. This ticket can start immediately.
          </p>
        )}
      </div>
    </>
  )
}
