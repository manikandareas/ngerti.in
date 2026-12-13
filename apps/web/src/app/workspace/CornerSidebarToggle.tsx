import { useContext } from 'react'

import { SidebarSearchButton } from '../../components/session-search/SidebarSearchButton'
import { SidebarToggleButton } from '../../components/Sidebar'
import { SidebarHistoryButtons } from '../../components/sidebar/history-buttons'

import { CornerHistoryContext, useWorkspacePane } from './WorkspacePaneContext'

/**
 * Class for the header that fills the window's top-left corner once the sidebar
 * is collapsed: it clears the macOS traffic lights (see styles/workspace.css).
 */
export const CORNER_TITLEBAR_CLASS = 'workspace-corner-titlebar'

/** The sidebar's own toggle plus Back/Forward, shown at the start of whichever header took over its corner. */
export function CornerSidebarToggle({ compact = false }: { compact?: boolean }) {
  const pane = useWorkspacePane()
  const ws = useContext(CornerHistoryContext)

  if (!pane?.cornerPane) return null

  return (
    <div
      data-workspace-corner=""
      className="titlebar-no-drag mr-1 flex flex-shrink-0 items-center gap-1"
    >
      <SidebarToggleButton collapsed onClick={pane.toggleSidebarCollapsed} />
      {ws && !compact && <SidebarSearchButton onSearch={() => ws.setSessionSearchOpen(true)} />}
      {ws && !compact && (
        <SidebarHistoryButtons
          canGoBack={ws.canGoBack}
          canGoForward={ws.canGoForward}
          onBack={() => ws.navigateHistory(-1)}
          onForward={() => ws.navigateHistory(1)}
          history={{
            entries: ws.surfaceHistory,
            index: ws.surfaceHistoryIndex,
            onJump: ws.workspaceActions.goToSurface,
          }}
        />
      )}
      {/* Window controls end here; the page's own title (avatar, name) follows. */}
      <span aria-hidden className="ml-1 h-4 w-px bg-line-control/60" />
    </div>
  )
}
