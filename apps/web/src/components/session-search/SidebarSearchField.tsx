import { Search } from 'lucide-react'

import { t } from '../../i18n'
import { Kbd } from '../ui/kbd'

import { noteSearchSource } from './searchSource'

/** ⌘K as a full-width field at the top of the sidebar list; it scrolls with the list. */
export function SidebarSearchField({ onSearch }: { onSearch: () => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        noteSearchSource('button')
        onSearch()
      }}
      className="titlebar-no-drag flex h-8 w-full items-center gap-2 rounded-lg bg-[var(--sidebar-overlay-hover)] px-2.5 text-[13px] text-tertiary outline-none transition-colors hover:text-secondary focus-visible:ring-2 focus-visible:ring-line-focus"
      data-search-trigger
    >
      <Search className="size-3.5 shrink-0" strokeWidth={1.8} />
      <span className="flex-1 text-left">{t('Search')}</span>
      <Kbd combo="mod+k" />
    </button>
  )
}
