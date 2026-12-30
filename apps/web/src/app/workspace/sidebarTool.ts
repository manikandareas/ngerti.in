import { emptyNavigation } from '../../lib/appRoutes'
import { desktopTabSession } from '../../lib/sessionDesktops'
import { createWorkspaceTabFromNavigation } from '../workspaceTabFactory'

import type { SidebarDetails } from './ConversationSidebarContext'
import type { WorkspaceController } from './useWorkspaceController'

export const TOOLS = ['Files', 'Computer', 'Browser', 'Terminal'] as const

export type Tool = (typeof TOOLS)[number]

export function category(active?: string): Tool | 'Resources' {
  if (active === 'team.files' || active === 'team.artifact') return 'Files'
  if (active === 'team.desktop') return 'Computer'
  if (active === 'team.browser') return 'Browser'
  if (active === 'team.terminal') return 'Terminal'

  return 'Resources'
}

export function openSidebarTool(
  ws: WorkspaceController,
  details: SidebarDetails,
  tool: Tool,
  sessionId: string | undefined,
) {
  const teamId = ws.scope?.teamId
  const { workspaceActions } = ws

  if (!teamId || (tool !== 'Browser' && !sessionId)) return
  const existing = ws.tabs.find((tab) => {
    if (category(tab.active) !== tool) return false
    if (tool === 'Browser') return true
    if (!sessionId) return false
    if (tool === 'Files')
      return (
        tab.active === 'team.files' &&
        (tab.fileSource?.sessionId ?? ws.selectedSessionId ?? '') === sessionId
      )
    if (tool === 'Terminal') return (tab.filter || ws.selectedSessionId || '') === sessionId

    return desktopTabSession(tab.id) === sessionId || tab.filter === `session:${sessionId}`
  })

  details.closeDetails()
  if (existing) {
    workspaceActions.activateTab(existing.id, { openDock: true })

    return
  }
  const scope = { kind: 'team' as const, teamId }
  const navigation =
    tool === 'Files' && sessionId
      ? emptyNavigation(scope, 'team.files', { filter: '/workspace/', fileSource: { sessionId } })
      : tool === 'Terminal'
        ? emptyNavigation(scope, 'team.terminal', { filter: sessionId })
        : tool === 'Computer'
          ? emptyNavigation(scope, 'team.desktop', { filter: `session:${sessionId}` })
          : emptyNavigation(scope, 'team.browser')

  workspaceActions.openTab(createWorkspaceTabFromNavigation(navigation), {
    openDock: true,
    replaceLoneFreshTab: true,
  })
}
