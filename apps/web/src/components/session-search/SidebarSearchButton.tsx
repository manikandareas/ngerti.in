import { Search } from 'lucide-react'

import { t } from '../../i18n'
import { Kbd } from '../ui/kbd'
import { Tooltip } from '../ui/tooltip'

import { noteSearchSource } from './searchSource'

/** ⌘K's button in the titlebar, beside the sidebar toggle and styled like it. */
export function SidebarSearchButton({
  onSearch,
  round = false,
}: {
  onSearch: () => void
  round?: boolean
}) {
  return (
    <Tooltip
      content={
        <span className="inline-flex items-center gap-1.5">
          {t('Search')} <Kbd combo="mod+k" />
        </span>
      }
    >
      <button
        type="button"
        onClick={() => {
          noteSearchSource('button')
          onSearch()
        }}
        className={
          round
            ? 'grid size-9 cursor-pointer place-items-center rounded-full border border-line-control/80 bg-state-hover text-primary hover:bg-state-selected focus-visible:ring-2 focus-visible:ring-line-focus'
            : 'titlebar-no-drag w-8 h-8 rounded-md flex items-center justify-center text-tertiary transition-colors hover:text-secondary hover:bg-[var(--sidebar-overlay-hover)]'
        }
        aria-label={t('Search')}
        data-search-trigger
      >
        <Search size={round ? 19 : 15} strokeWidth={round ? 1.75 : 1.5} />
      </button>
    </Tooltip>
  )
}
