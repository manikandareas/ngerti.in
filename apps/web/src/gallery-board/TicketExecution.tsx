import { Bot, ExternalLink, Link2, Play, RotateCcw, Square, Zap } from 'lucide-react'
import { Button } from '../components/ui/button'
import { StatusDot } from '../components/ui/status-dot'

import type { GalleryTicketModel } from './useGalleryTicket.ts'

export function TicketExecution({ ticket }: { ticket: GalleryTicketModel }) {
  const {
    card,
    onStartCard,
    onStopCard,
    onOpenTask,
    setShowResumeBox,
    copied,
    setCopied,
    currentCol,
    execDotTone,
  } = ticket

  return (
    <>
      {/* Execution & Linked Task Card */}
      <div className="rounded-xl border border-line-control/70 bg-surface-raised p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <StatusDot
              tone={execDotTone}
              label={card.executionState}
              className={card.executionState === 'running' ? 'animate-pulse' : undefined}
            />
            <span className="text-[12.5px] font-semibold capitalize text-primary">
              {card.executionState === 'waiting_deps'
                ? 'Waiting on prerequisites'
                : card.executionState === 'running'
                  ? card.stage === 'review'
                    ? 'Reviewing'
                    : 'Running'
                  : card.executionState}
            </span>
            {currentCol.autoStart && (
              <span
                title="Column has autoStart enabled"
                className="inline-flex items-center gap-0.5 rounded bg-status-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-status-warning"
              >
                <Zap className="h-2.5 w-2.5" />
                Auto
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] text-secondary transition-colors hover:bg-state-hover hover:text-primary"
            title="Copy ticket link"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        <div className="mt-3">
          {card.executionState === 'running' ? (
            <Button
              size="sm"
              variant="destructive"
              className="w-full"
              onClick={() => onStopCard(card.id)}
            >
              <Square className="h-3 w-3 fill-current" />
              Stop execution
            </Button>
          ) : card.executionState === 'blocked' ? (
            <Button
              size="sm"
              variant="primary"
              className="w-full"
              onClick={() => setShowResumeBox((v) => !v)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Resume execution
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              className="w-full"
              onClick={() => onStartCard(card.id)}
            >
              <Play className="h-3 w-3 fill-current" />
              {card.executionState === 'waiting_deps' ? 'Start when ready' : 'Start execution'}
            </Button>
          )}
        </div>

        <div className="mt-3 border-t border-line-control/60 pt-3">
          {card.workSessionId || card.reviewSessionId ? (
            <div className="space-y-1.5">
              {card.workSessionId && (
                <button
                  type="button"
                  onClick={() => onOpenTask(card.workSessionId!, card.title, 'work')}
                  className="flex w-full items-center justify-between rounded-lg border border-line-control/60 bg-surface-sunken px-2.5 py-2 text-left text-[12px] transition-colors hover:border-line-control hover:bg-state-hover"
                >
                  <span className="flex items-center gap-2">
                    <Bot className="h-3.5 w-3.5 text-link" />
                    <span className="font-medium text-primary">Work Task</span>
                    <span className="font-mono text-[11px] text-tertiary">
                      {card.workSessionId}
                    </span>
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-tertiary" />
                </button>
              )}
              {card.reviewSessionId && (
                <button
                  type="button"
                  onClick={() => onOpenTask(card.reviewSessionId!, card.title, 'review')}
                  className="flex w-full items-center justify-between rounded-lg border border-line-control/60 bg-surface-sunken px-2.5 py-2 text-left text-[12px] transition-colors hover:border-line-control hover:bg-state-hover"
                >
                  <span className="flex items-center gap-2">
                    <Bot className="h-3.5 w-3.5 text-status-success" />
                    <span className="font-medium text-primary">Review Task</span>
                    <span className="font-mono text-[11px] text-tertiary">
                      {card.reviewSessionId}
                    </span>
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-tertiary" />
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-lg bg-surface-sunken/80 px-2.5 py-2 text-[11.5px] leading-snug text-tertiary">
              No Task yet · created automatically when execution starts.
            </div>
          )}
        </div>
      </div>
    </>
  )
}
