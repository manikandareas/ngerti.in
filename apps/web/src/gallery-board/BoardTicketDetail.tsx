import { ChevronDown, ChevronUp, Lock, Star, Users, X } from 'lucide-react'
import { Button } from '../components/ui/button'

import { useGalleryTicket } from './useGalleryTicket.ts'
import { TicketDescription } from './TicketDescription'
import { TicketComments } from './TicketComments'
import { TicketExecution } from './TicketExecution'
import { TicketDetails } from './TicketDetails'

export function BoardTicketDetail(props: Parameters<typeof useGalleryTicket>[0]) {
  const ticket = useGalleryTicket(props)
  const { board, card, cardIndex, totalCards, onBack, onNavigate, onUpdateCard } = ticket

  return (
    <div className="flex min-h-screen flex-col bg-surface-sheet text-primary">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 flex h-12 items-center justify-between border-b border-line-control/70 bg-surface-sheet/95 px-5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2 text-[13px] text-secondary">
          <button type="button" onClick={onBack} className="transition-colors hover:text-primary">
            Board
          </button>
          <span className="text-tertiary">/</span>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 transition-colors hover:text-primary"
          >
            {board.visibility === 'private' ? (
              <Lock className="h-3 w-3 text-tertiary" />
            ) : (
              <Users className="h-3 w-3 text-tertiary" />
            )}
            <span>{board.name}</span>
          </button>
          <span className="text-tertiary">/</span>
          <span className="font-mono text-[12px] text-tertiary">#{card.key}</span>
          <span className="truncate font-medium text-primary">{card.title}</span>
          <button
            type="button"
            onClick={() => onUpdateCard(card.id, { starred: !card.starred })}
            className={`ml-0.5 rounded p-1 transition-colors hover:bg-state-hover ${
              card.starred ? 'text-status-warning' : 'text-tertiary'
            }`}
            title="Star ticket"
          >
            <Star className="h-3.5 w-3.5" fill={card.starred ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[12px] text-tertiary">
          <span className="mr-1 tabular-nums">
            {cardIndex + 1} / {totalCards}
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={cardIndex <= 0}
            onClick={() => onNavigate(-1)}
            title="Previous ticket"
          >
            <ChevronUp className="h-4 w-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={cardIndex >= totalCards - 1}
            onClick={() => onNavigate(1)}
            title="Next ticket"
          >
            <ChevronDown className="h-4 w-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={onBack} title="Back to Board (Esc)">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Main 2-Column Content */}
      <div className="mx-auto grid w-full max-w-[1160px] flex-1 grid-cols-1 gap-10 px-6 py-8 lg:grid-cols-[1fr_316px]">
        {/* Left Column */}
        <div className="min-w-0">
          <TicketDescription ticket={ticket} />

          <TicketComments ticket={ticket} />
        </div>

        {/* Right Column: Execution & Details Side Panels */}
        <aside className="space-y-3">
          <TicketExecution ticket={ticket} />

          <TicketDetails ticket={ticket} />
        </aside>
      </div>
    </div>
  )
}
