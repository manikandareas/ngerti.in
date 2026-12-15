import { useQuery } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { unsavedCodeFiles } from '../../../components/code/unsavedCodeFiles'
import { useCodeTerminals } from '../../../components/code/useCodeTerminals'
import { useComputerLabel } from '../../../components/code/useComputerLabel'
import {
  workspaceBindingKey,
  workspaceBindingQueryKey,
  workspaceGit,
  workspaceRepositories,
  workspaceRetention,
} from '../../../lib/projectWorkspace'
import { accountScoped } from '../../accountStorage'
import { usePaneId, useWorkspacePane } from '../WorkspacePaneContext'

import { useCodeBindings } from './codeBindings'
import { useCodeHost } from './CodeContext'
import { useCodePreferences } from './codePreferences'
import { panelSpace, restorePanel, savePanel } from './codeTabs'
import { usePanelFocus } from './usePanelFocus'

import type { CodeResource, CodeTab, PanelState } from './codeTabs'
import type { AgentConversation } from '../../../api'
import type { WorkspaceSearchState } from '../../../components/agent/summary/workspaceSearchState'
import type { ExplorerState } from '../../../components/code/CodeExplorer'
import type { CodeStatusQuery } from '../../../components/code/useCodeStatus'
import type { WorkspaceBinding } from '../../../lib/projectWorkspace'
import type { WorkspaceController } from '../useWorkspaceController'
import type { RefObject } from 'react'

export type CodePanelActions = {
  history: () => void
  browser: (url?: string) => void
  file: (path: string, line?: number, column?: number, keep?: boolean) => void
  side: (sessionId: string) => void
  diff: (runId?: string) => void
}

export type CodePanelProps = {
  status: CodeStatusQuery
  userName: string
  ws: WorkspaceController
  teamId: string
  task: AgentConversation
  sessionId: string
  binding: WorkspaceBinding
  projectId: string
  actions: RefObject<CodePanelActions | null>
  toolbar: HTMLElement | null
  contextBar: HTMLElement | null
  drawer: HTMLElement | null
  onCover: (value: boolean) => void
}
export function usePanelView(input: CodePanelProps) {
  const { status, teamId, task, sessionId, binding, projectId, onCover } = input
  const { autoDiff, autoPull, autoChild } = useCodePreferences()
  const code = useCodeHost()
  const project = code?.project
  const bindings = useCodeBindings()
  const paneId = usePaneId()
  const pane = useWorkspacePane()
  const active = pane?.active ?? true
  const key = `ngertiin.codePanel.v1.${JSON.stringify([
    teamId,
    sessionId,
    projectId,
    workspaceBindingKey(binding),
    paneId,
  ])}`
  const scope = accountScoped(key)
  const [explorer, setExplorer] = useState<ExplorerState>({})
  const terminal = useCodeTerminals(scope, teamId, sessionId, binding)
  const [closing, setClosing] = useState<{
    ids: string[]
    terms: string[]
    edits: string[]
    preview?: boolean
  }>()
  const [floating, float] = useState<string>()
  const label = useComputerLabel(teamId)(binding.computer)
  const deviceAvailable =
    Boolean(task.runtimeState?.canOpenDesktop) ||
    task.runtimeState?.tools?.some((row) => row.desktop)
  const [panel, setPanel] = useState(() => restorePanel(key))
  const root = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [launcher, setLauncher] = useState(false)
  const [popover, setPopover] = useState(false)
  const [closed, setClosed] = useState<{ tab: CodeTab; search?: WorkspaceSearchState }[]>([])
  const [dirty, setDirty] = useState(
    () => new Set(panel.tabs.filter((t) => unsavedCodeFiles.has(scope + t.id)).map((t) => t.id)),
  )
  const [recentTabs, setRecentTabs] = useState<string[]>(() => (panel.active ? [panel.active] : []))

  if (panel.active && recentTabs[0] !== panel.active) {
    const next = [panel.active, ...recentTabs.filter((id) => id !== panel.active)].slice(0, 6)

    setRecentTabs(next)
  }
  const keepMounted = (id: string) => dirty.has(id) || recentTabs.includes(id)
  const { narrow, maxWidth } = panelSpace(size.width)
  const wide = size.width >= 885
  const overlay =
    Boolean(floating) && floating === panel.active && !launcher && !narrow && !panel.maximized
  const cover = panel.visible && (narrow || panel.maximized)
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const host = status.isSuccess && status.data.revision === 1 ? status.data.host : undefined
  const canUseTerminal = host !== undefined && host.terminal !== false
  const canBrowse = Boolean(host?.browser)
  const retention = useQuery({
    queryKey: [...base, 'retention'],
    queryFn: () => workspaceRetention(teamId, sessionId),
    // Readiness below requires a check in this mount, including fast Back/Forward.
    refetchOnMount: 'always',
    retry: false,
    refetchInterval: active ? 12000 : false,
  })
  const retained = retention.data !== undefined && retention.data.state !== 'ready'
  const ready = retention.isFetchedAfterMount && retention.isSuccess
  const layout = useQuery({
    queryKey: [...base, 'repositories'],
    queryFn: () => workspaceRepositories(teamId, sessionId),
    enabled: ready && !retained,
    retry: false,
    staleTime: 5000,
  })
  const repositories = layout.data?.repositories ?? []
  const repository =
    repositories.find((row) => row.relativePath === panel.repository)?.relativePath ??
    repositories[0]?.relativePath
  const git = useQuery({
    queryKey: [...base, 'git', repository],
    queryFn: () => workspaceGit(teamId, sessionId, repository),
    enabled: ready && !retained && layout.isSuccess,
    retry: false,
    refetchInterval: active && !panel.visible && panel.details ? 12000 : false,
  })
  const repo = git.data?.available ? git.data : undefined
  const shared = { teamId, sessionId, binding }
  const update = useCallback(
    (change: Partial<PanelState>) =>
      setPanel((prev) =>
        (Object.keys(change) as (keyof PanelState)[]).every((key) => Object.is(prev[key], change[key]))
          ? prev
          : { ...prev, ...change },
      ),
    [],
  )

  useLayoutEffect(() => {
    if (!root.current?.parentElement) return
    const element = root.current.parentElement
    const measure = () => {
      const width = element.clientWidth
      const height = element.clientHeight

      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    }

    measure()
    const observer = new ResizeObserver(measure)

    observer.observe(element)

    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    onCover(cover)

    return () => onCover(false)
  }, [cover, onCover])
  const initialPanelRef = useRef(panel)
  const persistedPanelRef = useRef(false)

  useLayoutEffect(() => {
    if (
      !persistedPanelRef.current &&
      panel === initialPanelRef.current &&
      !panel.tabs.length &&
      !panel.visible &&
      panel.details &&
      panel.width === 480 &&
      panel.height === 255 &&
      !panel.repository
    )
      return
    persistedPanelRef.current = true
    savePanel(key, panel)
  }, [key, panel])
  const focus = usePanelFocus({ root, sessionId, active, launcher, panel })
  const { remember, focusChat, requestToolFocus } = focus
  const hide = () => {
    update({ visible: false })
    setLauncher(false)
    setPopover(false)
    focusChat()
  }
  const showLauncher = () => {
    remember()
    setPopover(false)
    setLauncher(true)
    update({ visible: true })
  }
  const dismissLauncher = () => {
    if (!panel.tabs.length) {
      hide()

      return
    }
    setLauncher(false)
    requestToolFocus()
  }
  const tools: [string, CodeResource][] = []

  if (!retained) tools.push(['F', { kind: 'files' }], ['⇧F', { kind: 'search' }])
  if (repo || retained)
    tools.push([
      'D',
      { kind: 'diff', selection: { mode: retained ? 'run' : 'working', repository } },
    ])
  if (!retained && canBrowse) tools.push(['B', { kind: 'browser', tab: '', profile: 'private' }])
  if (!retained && deviceAvailable) tools.push(['M', { kind: 'device' }])
  tools.push(['U', { kind: 'usage' }])
  if (!retained) {
    tools.push(
      ['H', { kind: 'history' }],
      ['A', { kind: 'subagents' }],
      ['S', { kind: 'chats' }],
      ['J', { kind: 'jobs' }],
      ['R', { kind: 'actions', repository }],
    )
    if (canUseTerminal) tools.push(['T', { kind: 'terminal', terminalId: '' }])
    if (repo) {
      tools.push(['G', { kind: 'git', repository }], ['C', { kind: 'attempts' }])
      if (repo.remotes.length)
        tools.push(['P', { kind: 'pulls', repository }], ['L', { kind: 'links', repository }])
    }
  }

  return {
    autoDiff,
    autoPull,
    autoChild,
    code,
    project,
    bindings,
    paneId,
    active,
    key,
    scope,
    terminal,
    explorer,
    setExplorer,
    closing,
    setClosing,
    float,
    label,
    deviceAvailable,
    panel,
    setPanel,
    root,
    size,
    launcher,
    setLauncher,
    popover,
    setPopover,
    closed,
    setClosed,
    dirty,
    setDirty,
    keepMounted,
    narrow,
    maxWidth,
    corner: cover && Boolean(pane?.cornerPane),
    wide,
    overlay,
    cover,
    canUseTerminal,
    canBrowse,
    retention,
    retained,
    ready,
    layout,
    repositories,
    repository,
    repo,
    shared,
    update,
    ...focus,
    hide,
    showLauncher,
    dismissLauncher,
    tools,
  }
}
export type PanelView = ReturnType<typeof usePanelView>
