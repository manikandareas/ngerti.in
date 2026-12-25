import clsx from 'clsx'
import { ChevronLeft, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { DEFAULT_SIDEBAR_WIDTH } from '../../components/sidebar/state'
import {
  SIDEBAR_GROUP_GAP_CLASS,
  SIDEBAR_GROUP_ITEMS_CLASS,
  SIDEBAR_GROUP_TITLE_CLASS,
  SIDEBAR_PANEL_PADDING_CLASS,
  SidebarNavIcon,
  SidebarNavItem,
} from '../../components/SidebarNavItem'
import { t } from '../../i18n'

import { searchSettingsNavGroups } from './settingsSearch'

import type { SettingsNavGroup } from './settingsNav'

const DESKTOP_SHELL = typeof window !== 'undefined' && 'ngertiinDesktop' in window

/**
 * The one Settings sidebar: personal groups first, then the team's. Search
 * matches page names and the settings on each page; a matched setting is listed
 * under its page and opens the page scrolled to it.
 */
export function SettingsNav({
  groups,
  section,
  onSelect,
  onBack,
  showSearch,
}: {
  groups: SettingsNavGroup[]
  section: string
  onSelect: (key: string, row?: string) => void
  onBack: () => void
  showSearch: () => void
}) {
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const visible = searchSettingsNavGroups(groups, query)
  const firstMatch = visible.at(0)?.items.at(0)
  const searching = query.trim() !== ''

  // `/` jumps to search, as in Linear, unless the person is typing somewhere.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null

      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      if (searchRef.current?.offsetWidth) searchRef.current.focus()
      else showSearch()
    }
    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showSearch])

  return (
    <aside
      style={{ width: DEFAULT_SIDEBAR_WIDTH }}
      className={clsx(
        SIDEBAR_PANEL_PADDING_CLASS,
        'flex flex-shrink-0 flex-col max-[720px]:flex-1',
      )}
    >
      {/* The desktop window's traffic lights sit here; a browser has none, so
          the sidebar starts at the top like the sheet beside it. */}
      {DESKTOP_SHELL ? (
        <div className="titlebar-drag desk-titlebar-row -mx-2.5 flex-shrink-0" />
      ) : (
        <div className="h-3 flex-shrink-0" />
      )}
      <button
        type="button"
        onClick={onBack}
        className="hidden h-7 w-fit items-center gap-1 rounded-md px-2 text-[13px] text-secondary transition-colors hover:text-main min-[720px]:flex"
      >
        <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.8} />
        {t('Back to app')}
      </button>
      <label className="mb-4 mt-2 flex h-7 items-center gap-2 rounded-full border border-line-control/70 bg-[var(--sidebar-overlay-hover)] px-2.5 text-tertiary transition-colors focus-within:border-line-active">
        <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && firstMatch)
              onSelect(firstMatch.key, firstMatch.matchedRows.at(0))
            if (e.key === 'Escape' && query) {
              e.stopPropagation()
              setQuery('')
            }
          }}
          placeholder={t('Search…')}
          aria-label={t('Search settings')}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-main outline-none placeholder:text-tertiary [&::-webkit-search-cancel-button]:hidden"
        />
        {searching ? (
          <button
            type="button"
            aria-label={t('Clear search')}
            onClick={() => setQuery('')}
            className="rounded-sm text-tertiary hover:text-main"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
        ) : (
          <kbd className="font-sans text-[11px] text-tertiary/80">/</kbd>
        )}
      </label>
      <nav className="-mx-1 mt-2 flex-1 overflow-y-auto px-1 scrollbar-thin">
        {visible.map((group) => (
          <div key={group.title} className={SIDEBAR_GROUP_GAP_CLASS}>
            <div className={SIDEBAR_GROUP_TITLE_CLASS}>{group.title}</div>
            <div className={SIDEBAR_GROUP_ITEMS_CLASS}>
              {group.items.map((item) => (
                <div key={item.key}>
                  <SidebarNavItem
                    compact
                    active={section === item.key}
                    onClick={() => onSelect(item.key, item.matchedRows.at(0))}
                    label={item.label}
                    icon={<SidebarNavIcon icon={item.icon} />}
                  />
                  {item.matchedRows.map((row) => (
                    <button
                      key={row}
                      type="button"
                      onClick={() => onSelect(item.key, row)}
                      className="flex h-7 w-full items-center truncate rounded-lg pl-9 pr-2 text-left text-[13px] text-secondary transition-colors hover:bg-state-hover hover:text-main"
                    >
                      {row}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
        {visible.length === 0 && (
          <div className={SIDEBAR_GROUP_TITLE_CLASS}>{t('No matching settings')}</div>
        )}
      </nav>
    </aside>
  )
}
