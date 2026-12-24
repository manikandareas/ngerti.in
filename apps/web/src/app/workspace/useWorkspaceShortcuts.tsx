import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect } from 'react'

import { restorePersistedTab } from '../../app/workspacePersistence'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { desktopRuntimeKey } from '../../hooks/useThisComputer'
import { refreshRuntimeLists } from '../../lib/query/runtime'
import { OPEN_COMPUTERS } from '../../views/onboarding/setup/agentSetupStore'
import {
  TEAM_SETTINGS_DEFAULT_SECTION,
  USER_SETTINGS_DEFAULT_SECTION,
} from '../../views/settings/settingsNav'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import { newWork } from './code/workMode'
import { usePaneId, useWorkspacePane } from './WorkspacePaneContext'

import type { WorkspaceActiveTabResult } from './useWorkspaceActiveTab'
import type { WorkspaceShellStateResult } from './useWorkspaceShellState'
import type { WorkspaceTabSyncResult } from './useWorkspaceTabSync'
import type { WorkspaceTakeoverResult } from './useWorkspaceTakeover'
import type { DesktopMode } from '../../workspace-oauth'
import type { QueryClient } from '@tanstack/react-query'

type Args = WorkspaceShellStateResult &
  WorkspaceTabSyncResult &
  Pick<WorkspaceActiveTabResult, 'currentTeam'> &
  Pick<WorkspaceTakeoverResult, 'invitationTakeoverOpen'>

type TrayAction = {
  action: string
  teamId?: string
  sessionId?: string
  readOnly?: boolean
  boardId?: string
  cardId?: string
  mode?: DesktopMode
}

type Pane = { paneId: ReturnType<typeof usePaneId>; paneActive: boolean; teamId: string | null }

function openNewChat(
  { setSettingsOpen, workspaceActions }: Pick<Args, 'setSettingsOpen' | 'workspaceActions'>,
  { teamId, paneId }: Pick<Pane, 'teamId' | 'paneId'>,
) {
  setSettingsOpen(false)
  workspaceActions.selectSession(null, {
    teamId: teamId ?? undefined,
    draftSurface: newWork(teamId, paneId),
  })
}

function setDesktopMode(
  mode: DesktopMode,
  queryClient: QueryClient,
  userId: string | undefined,
  openSettingsSection: Args['openSettingsSection'],
) {
  void workspaceDesktopBridge()
    ?.localRuntime?.({ action: 'set_mode', mode })
    .then((next) => {
      queryClient.setQueryData(desktopRuntimeKey(userId), next)
      void refreshRuntimeLists(queryClient)
      if (next.phase === 'cli-conflict') openSettingsSection('workspace.agent')
    })
    .catch(() => {
      // A refused change leaves the current mode in place.
    })
}

/** Tells the native menu which team it acts on, and runs what is picked there. */
function useTrayActions(a: Args, { paneId, paneActive, teamId }: Pane, takeoverOpen: boolean) {
  const queryClient = useQueryClient()
  const currentUserId = useCurrentUser()?.id
  const { workspaceActions, setSettingsOpen, openSettingsSection } = a

  useEffect(() => {
    if (!paneActive) return
    void workspaceDesktopBridge()
      ?.trayScope?.(teamId)
      .catch(() => {
        // The native menu remains unavailable until the workspace supplies its scope.
      })
  }, [paneActive, teamId])

  useEffect(() => {
    if (!paneActive || !workspaceDesktopBridge()?.trayScope) return

    const open = (event: Event) => {
      if (takeoverOpen) return
      const { detail } = event as CustomEvent<TrayAction | null>

      if (!detail) return
      if (detail.action === 'set-desktop-mode' && detail.mode) {
        setDesktopMode(detail.mode, queryClient, currentUserId, openSettingsSection)

        return
      }
      if (detail.action === 'settings') {
        openSettingsSection(USER_SETTINGS_DEFAULT_SECTION)
      } else if (detail.action === 'new-chat') {
        openNewChat({ setSettingsOpen, workspaceActions }, { teamId, paneId })
      } else if (
        detail.action === 'open-chat' &&
        teamId &&
        detail.teamId === teamId &&
        detail.sessionId
      ) {
        setSettingsOpen(false)
        workspaceActions.selectSession(detail.sessionId, { teamId, readOnly: detail.readOnly })
      } else if (
        (detail.action === 'open-board' || detail.action === 'open-board-card') &&
        teamId &&
        detail.teamId === teamId
      ) {
        setSettingsOpen(false)
        const nextFilter = [detail.boardId, detail.cardId].filter(Boolean).join('/')

        workspaceActions.openMainPage(teamId, (tab) => ({
          ...tab,
          active: 'team.board',
          filter: nextFilter,
        }))
      }
    }

    window.addEventListener('ngertiin:tray-action', open)

    return () => window.removeEventListener('ngertiin:tray-action', open)
  }, [
    paneActive,
    paneId,
    teamId,
    currentUserId,
    queryClient,
    takeoverOpen,
    openSettingsSection,
    setSettingsOpen,
    workspaceActions,
  ])
}

/**
 * App-level keyboard shortcuts beyond tab open/close (which live in
 * useWorkspaceTabLifecycle): ⌘, user settings, ⇧⌘, team settings, ⌘B sidebar, ⌘/ shortcut help,
 * ⌘1-9 tab switching and ⌘⇧T reopen-closed-tab. All of them arrive as
 * `app:shortcut` IPC actions captured by the main process's
 * before-input-event handler (electron/main/windows.ts), so they keep
 * working while an xterm terminal or Monaco editor has focus.
 */
export function useWorkspaceShortcuts(a: Args) {
  const paneId = usePaneId()
  const paneActive = useWorkspacePane()?.active ?? true
  const {
    workspaceActions,
    settingsOpen,
    setSettingsOpen,
    setSessionSearchOpen,
    setSettingsInitialSection,
    openSettingsSection,
    shortcutsHelpOpen,
    setShortcutsHelpOpen,
    toggleSidebarCollapsed,
    createOrJoinOpen,
    onboardingActive,
    invitationTakeoverOpen,
    closedTabSnapshotsRef,
  } = a

  const teamId = a.currentTeam?.id ?? null
  const takeoverOpen = onboardingActive || createOrJoinOpen || invitationTakeoverOpen

  useTrayActions(a, { paneId, paneActive, teamId }, takeoverOpen)

  const reopenLastClosedTab = useCallback(() => {
    const snapshot = closedTabSnapshotsRef.current.pop()

    if (!snapshot) return
    // Same restore path duplicateTab uses: fresh id, runtime state (SSH PTY,
    // loading flags) reset, navigation history carried over.
    const tab = restorePersistedTab(snapshot)

    if (tab) workspaceActions.openTab(tab)
  }, [closedTabSnapshotsRef, workspaceActions])

  // A cloud computer a new user just made: its card on Computers adds its runtimes.
  useEffect(() => {
    if (!paneActive) return
    const open = (event: Event) =>
      openSettingsSection(
        event instanceof CustomEvent && event.detail === 'plan'
          ? 'workspace.billing'
          : 'workspace.agent',
      )

    window.addEventListener(OPEN_COMPUTERS, open)

    return () => window.removeEventListener(OPEN_COMPUTERS, open)
  }, [paneActive, openSettingsSection])

  useEffect(() => {
    if (!paneActive || typeof window.api.onAppShortcut !== 'function') return

    const toggleSettings = (section: string) => {
      if (!settingsOpen) setSettingsInitialSection(section)
      setSettingsOpen(!settingsOpen)
    }

    return window.api.onAppShortcut((action) => {
      if (action === 'toggle-sidebar') {
        toggleSidebarCollapsed()

        return
      }
      if (action === 'reopen-closed-tab') {
        const unhandled = window.dispatchEvent(
          new CustomEvent('ngertiin:code-shortcut', { detail: action, cancelable: true }),
        )

        if (unhandled) reopenLastClosedTab()

        return
      }
      const tabMatch = /^select-tab-([1-9])$/.exec(action)

      if (tabMatch) {
        const n = Number(tabMatch[1])

        // Browser convention: ⌘9 is "last tab", not the literal ninth.
        workspaceActions.selectTabAt(n === 9 ? 'last' : n - 1)

        return
      }
      // Overlay-opening shortcuts are suppressed while a takeover owns the
      // window: the onboarding branch returns before SettingsPage renders, and
      // CreateOrJoinTeamView stacks above it in DOM order.
      if (takeoverOpen) return
      if (action === 'search-sessions') {
        setSettingsOpen(false)
        setSessionSearchOpen((open) => !open)

        return
      }
      if (action === 'new-chat') {
        openNewChat({ setSettingsOpen, workspaceActions }, { teamId, paneId })

        return
      }
      if (action === 'open-computers') {
        openSettingsSection('workspace.computers')

        return
      }
      if (action === 'open-updates') {
        openSettingsSection('device.updates')

        return
      }
      if (action === 'open-settings') {
        toggleSettings(USER_SETTINGS_DEFAULT_SECTION)
      } else if (action === 'open-team-settings') {
        toggleSettings(TEAM_SETTINGS_DEFAULT_SECTION)
      } else if (action === 'shortcuts-help') {
        setShortcutsHelpOpen(!shortcutsHelpOpen)
      }
    })
  }, [
    paneActive,
    paneId,
    teamId,
    workspaceActions,
    settingsOpen,
    shortcutsHelpOpen,
    takeoverOpen,
    toggleSidebarCollapsed,
    reopenLastClosedTab,
    setSettingsOpen,
    setSessionSearchOpen,
    setSettingsInitialSection,
    openSettingsSection,
    setShortcutsHelpOpen,
  ])

  // The chat's ⋯ menu shortcuts (SessionHeaderMenu) stay off while Settings
  // or a takeover covers the chat, so they never act on a chat out of sight.
  const chatShortcutsLive = paneActive && !settingsOpen && !takeoverOpen

  return { reopenLastClosedTab, chatShortcutsLive }
}

export type WorkspaceShortcutsResult = ReturnType<typeof useWorkspaceShortcuts>
