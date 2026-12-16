import { useQuery } from '@tanstack/react-query'
import { useMemo, createContext, useContext, useCallback, useRef } from 'react'

import { toast } from '../../../components/ui/toast'
import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { queryKeys } from '../../../lib/query/keys'
import { runtimeFilePathFromHref } from '../../../lib/runtimeFileLink'
import { request, withQuery } from '../../../workspace-request'

import { checkoutPath } from './codeTabs'

import type { CodePanelActions } from './CodePanels'
import type { CodeDraft } from './workMode'
import type { AgentConversation } from '../../../api'
import type { SessionConfigPick } from '../../../api/session-config-types'
import type { Project } from '../../../lib/projectRegistry'
import type { WorkspaceBinding } from '../../../lib/projectWorkspace'
import type { AgentProvider } from '../../../types/runtime'
import type { ReactNode, RefObject } from 'react'

type ProjectBot = {
  id: string
  name: string
  revision: string
  runtimeId: string
  agentRuntime: AgentProvider
  permissionMode: 'auto' | 'bypass'
  providerConnectionId?: string
  pick: SessionConfigPick
}

const EMPTY_BOTS: ProjectBot[] = []

export function useProjectBots(teamId: string, projectId?: string, choice?: CodeDraft['bot']) {
  const query = useQuery({
    queryKey: [...queryKeys.team(teamId), 'project-bots', projectId],
    queryFn: () =>
      request<ProjectBot[]>(
        withQuery(`/agent/projects/${encodeURIComponent(projectId ?? '')}/bots`, { teamId }),
      ),
    enabled: Boolean(projectId) && Boolean(teamId),
    staleTime: 5000,
    retry: false,
  })
  const bots = query.isSuccess && projectId ? query.data : EMPTY_BOTS
  const bot = useMemo(
    () => choice && bots.find((row) => row.id === choice.id && row.revision === choice.revision),
    [choice, bots],
  )
  const refetch = query.refetch
  const retryBots = useMemo(
    () => (query.isError ? () => void refetch() : undefined),
    [query.isError, refetch],
  )

  return useMemo(
    () => ({
      bot,
      bots,
      checkingBots: query.isLoading,
      retryBots,
    }),
    [bot, bots, query.isLoading, retryBots],
  )
}

export type CodeEditor = {
  sessionId: string
  element: HTMLDivElement
  restoreFocus: () => void
  attach: (file: File, text: string) => boolean
  /** Send `text` to this session as a new turn (queued while one runs), leaving the draft alone. */
  send: (text: string) => boolean
}
export type CodeHost = {
  workspace?: {
    sessionId: string
    binding: import('../../../api/workspace-binding').WorkspaceBinding
  }
  fileDrop?: { sessionId: string; key: string; supported?: boolean | null }
  bot?: ProjectBot
  bots?: ProjectBot[]
  checkingBots?: boolean
  retryBots?: () => void
  draft?: CodeDraft
  activity: import('./codePreferences').CodePreferences['activity']
  selectTask?: (id: string) => void
  advance: () => void
  attachToDraft?: (text: string) => boolean
  launch: (id: string) => () => Promise<void>
  project?: Project
  projectOnline?: boolean
  chooseDraft: (draft: CodeDraft) => void
  toolbar?: ReactNode
  registerContextBar?: (element: HTMLDivElement | null) => void
  openFile: (path: string, line?: number, column?: number, keep?: boolean) => void
  openLink?: (href: string) => boolean
  editor?: RefObject<CodeEditor | null>
  registerEditor?: (editor: CodeEditor) => () => void
  openHistory?: () => void
  forkTask?: () => void
  openDiff: (runId?: string) => void
}
export const CodeContext = createContext<CodeHost | null>(null)
export const useCodeHost = () => useContext(CodeContext)

export function useCodeEditor() {
  const editor = useRef<CodeEditor | null>(null)
  const registerEditor = useCallback((value: CodeEditor) => {
    editor.current = value

    return () => {
      if (editor.current === value) editor.current = null
    }
  }, [])

  return { editor, registerEditor }
}

export function useCodeActionForwarders(
  actions: RefObject<CodePanelActions | null>,
  binding?: WorkspaceBinding,
) {
  const openHistory = useStableCallback(() => actions.current?.history())
  const openFile = useStableCallback(
    (path: string, line?: number, column?: number, keep?: boolean) =>
      actions.current?.file(path, line, column, keep),
  )
  const openDiff = useStableCallback((runId?: string) => actions.current?.diff(runId))
  const openLink = useStableCallback((href: string) => {
    if (
      /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(href) &&
      actions.current
    ) {
      actions.current.browser(href)

      return true
    }
    const resolved = runtimeFilePathFromHref(href)

    if (!resolved || !binding || !actions.current) return false
    const path = resolved.startsWith(`${binding.path}/`)
      ? resolved.slice(binding.path.length + 1)
      : !href.startsWith('/') && resolved.startsWith('/workspace/')
        ? resolved.slice('/workspace/'.length)
        : undefined

    if (!path || !checkoutPath(path)) {
      toast.error(t('This file is outside the current checkout.'))

      return true
    }
    const match = /(?::|#L)(\d+)(?::(\d+))?$/.exec(href)

    actions.current.file(
      path,
      match ? Number(match[1]) : undefined,
      match?.[2] ? Number(match[2]) : undefined,
    )

    return true
  })

  return useMemo(
    () => ({ openHistory, openFile, openDiff, openLink }),
    [openHistory, openFile, openDiff, openLink],
  )
}

export function useMemoCodeHost({
  workspace,
  fileDrop,
  bot,
  bots,
  checkingBots,
  retryBots,
  draft,
  activity,
  selectTask,
  advance,
  attachToDraft,
  launch,
  project,
  projectOnline,
  chooseDraft,
  toolbar,
  registerContextBar,
  openFile,
  openLink,
  editor,
  registerEditor,
  openHistory,
  forkTask,
  openDiff,
}: CodeHost): CodeHost {
  return useMemo(
    () => ({
      workspace,
      fileDrop,
      bot,
      bots,
      checkingBots,
      retryBots,
      draft,
      activity,
      selectTask,
      advance,
      attachToDraft,
      launch,
      project,
      projectOnline,
      chooseDraft,
      toolbar,
      registerContextBar,
      openFile,
      openLink,
      editor,
      registerEditor,
      openHistory,
      forkTask,
      openDiff,
    }),
    [
      workspace,
      fileDrop,
      bot,
      bots,
      checkingBots,
      retryBots,
      draft,
      activity,
      selectTask,
      advance,
      attachToDraft,
      launch,
      project,
      projectOnline,
      chooseDraft,
      toolbar,
      registerContextBar,
      openFile,
      openLink,
      editor,
      registerEditor,
      openHistory,
      forkTask,
      openDiff,
    ],
  )
}

export function useWorkspaceBinding(workspace: AgentConversation['workspace']) {
  return useMemo(
    () =>
      workspace?.computer && workspace.projectId
        ? {
            path: workspace.path,
            workspaceId: workspace.workspaceId,
            computer: {
              ownerId: workspace.computer.ownerId,
              deviceId: workspace.computer.deviceId,
            },
          }
        : undefined,
    [
      workspace?.path,
      workspace?.workspaceId,
      workspace?.computer?.ownerId,
      workspace?.computer?.deviceId,
      workspace?.projectId,
    ],
  )
}
