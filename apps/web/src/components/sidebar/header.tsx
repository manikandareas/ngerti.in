import { SidebarSearchButton } from '../session-search/SidebarSearchButton'

import { SidebarHistoryButtons } from './history-buttons'
import { SidebarToggleButton } from './nav-stack'

import type { ChatLookup, HistoryTimeline } from './historyRows'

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
}: {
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
      </div>
      <div>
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
