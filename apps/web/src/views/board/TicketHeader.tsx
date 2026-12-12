import {
  ArrowRightLeft,
  Hash,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Lock,
  MoreHorizontal,
  Trash2,
  Users,
} from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuSubmenu, MenuTrigger } from '../../components/ui/menu'
import { MenuSeparator, MenuSubmenuTrigger } from '../../components/ui/menu-extras'
import { t } from '../../i18n'

import { copyCardId } from './copyCardId'
import { HEADER_BUTTON } from './TicketSections'

import type { BoardCardItem, BoardSummary } from './types'

const ICON = 'h-3.5 w-3.5'

/** Breadcrumb with the ticket's rare actions behind "…", then stepping between tickets. */
export function TicketHeader({
  board,
  card,
  boards,
  boardCards,
  busy,
  onBack,
  onSelectCard,
  onMoveToBoard,
  onDelete,
}: {
  board: BoardSummary
  card: BoardCardItem
  boards: BoardSummary[]
  boardCards: BoardCardItem[]
  busy: boolean
  onBack: () => void
  onSelectCard: (cardId: string) => void
  onMoveToBoard: (board: BoardSummary) => void
  onDelete: () => void
}) {
  const cardIndex = boardCards.findIndex((item) => item.id === card.id)
  const prevCard = boardCards[cardIndex - 1]
  const nextCard = boardCards[cardIndex + 1]
  const otherBoards = boards.filter((b) => b.id !== board.id)
  const running = card.run_status === 'running' || card.run_status === 'cancel_requested'

  return (
    <header className="sheet-titlebar-row titlebar-drag flex shrink-0 items-center justify-between gap-2 pl-3 pr-3">
      <nav
        aria-label={t('Breadcrumb')}
        className="titlebar-no-drag flex min-w-0 items-center gap-1 text-[13px] text-secondary"
      >
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 transition-colors hover:bg-state-hover hover:text-primary"
        >
          {board.visibility === 'private' ? (
            <Lock className="h-3 w-3 shrink-0 text-tertiary" />
          ) : (
            <Users className="h-3 w-3 shrink-0 text-tertiary" />
          )}
          <span className="truncate">{board.name}</span>
        </button>
        <ChevronRight className={`${ICON} shrink-0 text-tertiary`} />
        <span className="flex min-w-0 items-center gap-2 px-1">
          <span className="shrink-0 font-mono text-[12px] text-tertiary">{card.key}</span>
          <span className="truncate text-primary">{card.title}</span>
        </span>
        <Menu>
          <MenuTrigger
            aria-label={t('Ticket actions')}
            title={t('Ticket actions')}
            className={HEADER_BUTTON}
          >
            <MoreHorizontal className="h-4 w-4" />
          </MenuTrigger>
          <MenuContent align="start" className="w-52">
            {otherBoards.length > 0 && (
              <>
                <MenuSubmenu>
                  <MenuSubmenuTrigger
                    icon={<ArrowRightLeft className={ICON} />}
                    chevron={<ChevronRight className={ICON} />}
                    disabled={busy}
                  >
                    {t('Move to board')}
                  </MenuSubmenuTrigger>
                  <MenuContent alignOffset={-4} className="w-56">
                    {otherBoards.map((target) => (
                      <MenuItem
                        key={target.id}
                        icon={
                          target.visibility === 'private' ? (
                            <Lock className={ICON} />
                          ) : (
                            <Users className={ICON} />
                          )
                        }
                        onClick={() => onMoveToBoard(target)}
                      >
                        <span className="block truncate">{target.name}</span>
                      </MenuItem>
                    ))}
                  </MenuContent>
                </MenuSubmenu>
                <MenuSeparator />
              </>
            )}
            <MenuItem
              icon={<Hash className={ICON} />}
              onClick={() => void copyCardId(card.key)}
            >
              {t('Copy ID')}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              destructive
              disabled={busy || running}
              icon={<Trash2 className={ICON} />}
              onClick={onDelete}
            >
              {t('Delete ticket')}
            </MenuItem>
          </MenuContent>
        </Menu>
      </nav>

      <div className="titlebar-no-drag flex items-center gap-0.5">
        {cardIndex >= 0 && boardCards.length > 1 && (
          <>
            <span className="mr-1 text-[12px] tabular-nums text-tertiary">
              {cardIndex + 1} / {boardCards.length}
            </span>
            <button
              type="button"
              disabled={!prevCard}
              onClick={() => prevCard && onSelectCard(prevCard.id)}
              className={HEADER_BUTTON}
              aria-label={t('Previous ticket')}
              title={t('Previous ticket')}
            >
              <ChevronUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!nextCard}
              onClick={() => nextCard && onSelectCard(nextCard.id)}
              className={HEADER_BUTTON}
              aria-label={t('Next ticket')}
              title={t('Next ticket')}
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </header>
  )
}
