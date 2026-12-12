import { Columns3 } from 'lucide-react'

import { t } from '../../i18n'
import { usesWorkspaceClient } from '../../workspace-client'
import { SidebarSearchButton } from '../session-search/SidebarSearchButton'
import { Tooltip } from '../ui/tooltip'

import { SidebarHistoryButtons } from './history-buttons'
import { SidebarToggleButton } from './nav-stack'

import type { ChatLookup, HistoryTimeline } from './historyRows'
import type { SidebarStatsButtonProps } from './SidebarStatsButton'

/**
 * The 44px strip at the top of the sidebar: the collapse toggle on the leading
 * edge, history buttons on the trailing one. Doubles as the window titlebar.
 */
export function SidebarHeaderBar({
  collapsed,
  onToggleCollapse,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  history,
  chatOf,
  onSearch,
  stats,
}: {
  stats?: SidebarStatsButtonProps
  collapsed: boolean
  onToggleCollapse?: () => void
  canGoBack: boolean
  canGoForward: boolean
  onBack?: () => void
  onForward?: () => void
  history?: HistoryTimeline
  chatOf?: ChatLookup
  /** Opens ⌘K. */
  onSearch?: () => void
}) {
  return (
    <div className="sidebar-header-bar titlebar-drag desk-titlebar-row flex-shrink-0 flex items-center justify-between pl-2 pr-2">
      {/* On macOS the leading padding clears the traffic lights; elsewhere
        (Windows/Linux) there are none, and pl-2 centers the toggle
        icon over the nav rows' 14px icons. */}
      <div className="titlebar-no-drag flex items-center titlebar-lead-pad">
        {onToggleCollapse && (
          <SidebarToggleButton collapsed={collapsed} onClick={onToggleCollapse} />
        )}
        {onSearch && <SidebarSearchButton onSearch={onSearch} />}
        {stats && usesWorkspaceClient && (
          <Tooltip content={t('Board')}>
            <button
              type="button"
              aria-label={t('Board')}
              aria-pressed={stats.active === 'team.board'}
              className="flex size-8 items-center justify-center rounded-md text-tertiary hover:bg-[var(--sidebar-overlay-hover)] hover:text-secondary aria-pressed:bg-[var(--sidebar-overlay-active)] aria-pressed:text-secondary"
              onClick={() => stats.onSelect('team.board')}
            >
              <Columns3 className="size-[15px]" strokeWidth={1.5} />
            </button>
          </Tooltip>
        )}
      </div>
      <div className={stats ? '[&_button]:w-6' : undefined}>
        <SidebarHistoryButtons
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onBack={onBack}
          onForward={onForward}
          history={history}
          chatOf={chatOf}
        />
      </div>
    </div>
  )
}
