// The workspace controller the gallery supplies; the dock views it drives are the production ones.
import { useCallback, useState } from 'react'

import { createWorkspaceTab } from '../app/workspaceTabFactory'
import { toast } from '../components/ui/toast'
import { TEAM, TASK, TEAM_INFO } from './fixtures'
import type { WorkspaceController } from '../app/workspace/useWorkspaceController'
import type { WorkspaceTabState } from '../app/workspaceTabState'

const noop = () => {}
const notify = (label: string) => toast.success('Gallery only', label)
const openLink = (href: string) => {
  notify(href)
  return true
}

export function useGalleryWorkspace(initial: () => WorkspaceTabState[]) {
  const [tabs, setTabs] = useState<WorkspaceTabState[]>(initial)
  const [activeTabId, setActiveTabId] = useState(tabs[0]!.id)
  const [dockOpen, setDockOpen] = useState(true)
  const [workspaceDockExpanded, setWorkspaceDockExpanded] = useState(false)
  const [mountedTabIds, setMountedTabIds] = useState(new Set([activeTabId]))
  const [left, setLeft] = useState<HTMLDivElement | null>(null)
  const [right, setRight] = useState<HTMLDivElement | null>(null)
  const select = (id: string) => {
    setActiveTabId(id)
    setMountedTabIds((before) => new Set([...before, id]))
  }
  const add = (active = 'team.new-tab', filter = '', browserUrl?: string) => {
    const tab = { ...createWorkspaceTab(TEAM), active, filter, browserUrl }
    setTabs((before) => [...before, tab])
    select(tab.id)
    setDockOpen(true)
  }
  const updateTab = useCallback(
    (id: string, update: (tab: WorkspaceTabState) => WorkspaceTabState) =>
      setTabs((before) => before.map((tab) => (tab.id === id ? update(tab) : tab))),
    [],
  )
  const activeTab = tabs.find((tab) => tab.id === activeTabId)
  const openKey = (key: string) =>
    add(
      key,
      key === 'team.files' ? '/workspace/' : '',
      key === 'team.browser' ? 'https://example.invalid' : undefined,
    )
  const close = (id: string) => {
    const remaining = tabs.filter((tab) => tab.id !== id)
    if (!remaining.length) {
      const next = createWorkspaceTab(TEAM)
      setTabs([next])
      select(next.id)
      setDockOpen(false)
    } else {
      setTabs(remaining)
      if (id === activeTabId) select(remaining[0]!.id)
    }
  }
  // Only this gallery supplies the controller; the dock, tab strip, launcher,
  // file viewer and artifact viewer below are the production components.
  const ws = {
    dockOpen,
    workspaceDockExpanded,
    setWorkspaceDockExpanded,
    scope: { kind: 'team', teamId: TEAM },
    teams: [TEAM_INFO],
    tabs,
    tabBuckets: {},
    mountedTabIds,
    activeTabId,
    activeTab,
    selectedSessionId: TASK,
    mainPageOpen: false,
    chatShortcutsLive: true,
    workspaceActions: {
      toggleDock: () => setDockOpen((value) => !value),
      setDockOpen,
      activateTab: select,
    },
    databaseConnectionsByTeam: {},
    grafanaInstancesByTeam: {},
    githubInstallationsByTeam: {},
    gitlabBindingsByTeam: {},
    stableOpenNgertiinLinkFromChat: openLink,
    stableOpenSessionResource: openLink,
    toolbarSlots: { left, right, setOccupied: noop },
    setToolbarLeftEl: setLeft,
    setToolbarRightEl: setRight,
    toolbarSegments: [],
    filter: activeTab?.filter ?? '',
    count: undefined,
    viewLoading: false,
    namespaces: [],
    switching: false,
    showListControls: false,
    toolbarHasControls: true,
    setToolbarPrimaryAction: noop,
    setActiveFilter: (filter: string) => updateTab(activeTabId, (tab) => ({ ...tab, filter })),
    onRefresh: () => updateTab(activeTabId, (tab) => ({ ...tab, refreshKey: tab.refreshKey + 1 })),
    updateTab,
    newTab: () => add(),
    closeTab: close,
    duplicateTab: (id: string) => {
      const tab = tabs.find((t) => t.id === id)
      if (tab) add(tab.active, tab.filter, tab.browserUrl)
    },
    closeOtherTabs: (id: string) => {
      setTabs((before) => before.filter((t) => t.id === id))
      select(id)
    },
    reorderTab: noop,
    toggleSidebarCollapsed: noop,
    copyLink: async (href: string) => notify(href),
    rootIntegrations: [],
    accounts: undefined,
    onSidebarOpenKey: openKey,
    onSidebarOpenPath: (href: string) => add('team.browser', '', href),
    stableOpenConversationHere: () => notify('Open conversation'),
    stableOpenInChat: () => notify('Ask agent'),
    stableOpenAgentChatWithPrompt: noop,
    stableOpenNodeLink: noop,
    stableOpenPlanInChat: noop,
    stableDockAgentToSidebar: noop,
    stableEnterCluster: noop,
    setAgentSessionTitle: noop,
    consumeChatPrompt: noop,
    clearSidebarAgentPagePendingImport: noop,
    openSettingsSection: noop,
    openAuditConversation: noop,
    setBindGithubTarget: noop,
    setBindGitlabTarget: noop,
    enterScopeInTab: noop,
    openLightsailSshTab: noop,
    openEc2SshTab: noop,
    openGceSshTab: noop,
  } as unknown as WorkspaceController
  return ws
}
