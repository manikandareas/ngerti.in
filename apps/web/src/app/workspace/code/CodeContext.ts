import { useQuery } from '@tanstack/react-query'
import { request, withQuery } from '../../../workspace-request'
import { queryKeys } from '../../../lib/query/keys'
import type { SessionConfigPick } from '../../../api/session-config-types'
import type { AgentProvider } from '../../../types/runtime'
import type { ReactNode, RefObject } from 'react'
import { createContext, useContext, useCallback, useRef } from 'react'
import type { CodeDraft } from './workMode'
import type { Project } from '../../../lib/projectRegistry'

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

export function useProjectBots(teamId: string, projectId?: string, choice?: CodeDraft['bot']) {
  const query = useQuery({
    queryKey: [...queryKeys.team(teamId), 'project-bots', projectId],
    queryFn: () =>
      request<ProjectBot[]>(
        withQuery('/agent/projects/' + encodeURIComponent(projectId ?? '') + '/bots', { teamId }),
      ),
    enabled: !!projectId && !!teamId,
    staleTime: 5000,
    retry: false,
  })
  const bots = query.isSuccess && projectId ? query.data : []
  const bot = choice && bots.find((row) => row.id === choice.id && row.revision === choice.revision)

  return {
    bot,
    bots,
    checkingBots: query.isLoading,
    retryBots: query.isError ? () => void query.refetch() : undefined,
  }
}

export type CodeEditor = {
  sessionId: string
  element: HTMLDivElement
  restoreFocus: () => void
  attach: (file: File, text: string) => boolean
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
  chooseDraft: (draft: CodeDraft) => void
  toolbar?: ReactNode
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
