import { newWork } from './code/workMode'
import { usePaneId } from './WorkspacePaneContext'
import { useCallback } from 'react'

import { SWITCH_TEAM_PREFIX } from '../../components/session-search/paletteCommands'
import {
  TEAM_SETTINGS_DEFAULT_SECTION,
  USER_SETTINGS_DEFAULT_SECTION,
} from '../../views/settings/settingsNav'

import type { WorkspaceController } from './useWorkspaceController'

/** Runs a ⌘K page or action through the same paths as the sidebar and the app shortcuts. */
export function usePaletteCommand(ws: WorkspaceController) {
  const paneId = usePaneId()
  const teamId = ws.scope?.teamId
  const sessionId = ws.selectedSessionId
  const {
    setSessionSearchOpen,
    onSidebarSelect,
    workspaceActions,
    toggleSidebarCollapsed,
    openSettingsSection,
    setShortcutsHelpOpen,
    switchTeam,
  } = ws

  return useCallback(
    (id: string, searchText?: string) => {
      setSessionSearchOpen(false)
      if (id === 'new-chat') {
        workspaceActions.selectSession(null, {
          teamId: teamId ?? undefined,
          draftSurface: newWork(teamId, paneId),
        })
      } else if (id.startsWith('code.'))
        window.dispatchEvent(
          new CustomEvent('ngertiin:code-shortcut', {
            detail: { id, teamId, sessionId, paneId, searchText },
            cancelable: true,
          }),
        )
      else if (id === 'toggle-sidebar') toggleSidebarCollapsed()
      else if (id === 'open-settings') openSettingsSection(USER_SETTINGS_DEFAULT_SECTION)
      else if (id === 'open-team-settings') openSettingsSection(TEAM_SETTINGS_DEFAULT_SECTION)
      else if (id === 'shortcuts-help') setShortcutsHelpOpen(true)
      else if (id.startsWith(SWITCH_TEAM_PREFIX)) switchTeam(id.slice(SWITCH_TEAM_PREFIX.length))
      else onSidebarSelect(id)
    },
    [
      teamId,
      sessionId,
      paneId,
      setSessionSearchOpen,
      onSidebarSelect,
      workspaceActions,
      toggleSidebarCollapsed,
      openSettingsSection,
      setShortcutsHelpOpen,
      switchTeam,
    ],
  )
}
