import { Bot, Check, Sparkles, X } from 'lucide-react'
import { Button } from '../components/ui/button'

import type { GalleryBoardModel } from './useGalleryBoard.ts'

export function BoardSimulator({ model }: { model: GalleryBoardModel }) {
  const {
    simOpen,
    setSimOpen,
    simChiefAddColumn,
    simBotCreateTicket,
    simBotSubmitWork,
    simReviewerDecision,
  } = model

  return (
    <>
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
    </>
  )
}
