import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import {
  reconcileWorkspaceOperation,
  workspacePendingOperation,
  workspaceBindingQueryKey,
  promoteWorkspaceScratch,
  workspaceRepositories,
  workspaceRetention,
} from '../../../lib/projectWorkspace'
import { queryKeys } from '../../../lib/query/keys'
import { applyChange } from '../../channels/agentChanges'
import { toast } from '../../ui/toast'
import type { AgentConversation } from '../../../api/agent-types'
import type { DiffSelection, WorkspaceBinding } from '../../../lib/projectWorkspace'

export function useProjectWorkspace({
  teamId,
  sessionId,
  path,
  projectId,
  workspaceId,
  computer,
  scratch,
  onReference,
  projectFork,
  parentSessionId,
  canFork,
  onOpenSession,
  onOpenSideSession,
  onOpenLink,
  detailsOnly,
}: {
  teamId: string
  sessionId: string
  path: string
  projectId?: string
  workspaceId?: string
  computer: WorkspaceBinding['computer']
  scratch?: boolean
  onReference?: (path: string) => void
  projectFork?: AgentConversation['projectFork']
  parentSessionId?: string
  canFork?: boolean
  onOpenSession: (sessionId: string) => void
  onOpenSideSession?: (sessionId: string) => void
  onOpenLink: (url: string) => void
  detailsOnly?: { retained: boolean }
}) {
  const [fork, setFork] = useState<'fork' | 'side-chat' | null>(null)
  const [tab, setTab] = useState<'files' | 'git' | 'changes' | 'actions' | 'pulls' | null>(null)
  const [selection, setSelection] = useState<DiffSelection>()
  const [checking, setChecking] = useState(false)
  const [promoting, setPromoting] = useState(false)
  const [promoteName, setPromoteName] = useState<string | null>(null)
  const [terminal, setTerminal] = useState<{ actionId?: string; repository?: string } | null>(null)
  const [selectedRepository, setSelectedRepository] = useState<string | undefined>()
  const [actionRepository, setActionRepository] = useState<string | undefined>()
  const client = useQueryClient()
  const binding = useMemo(
    () => ({
      path,
      workspaceId,
      computer: { ownerId: computer.ownerId, deviceId: computer.deviceId },
    }),
    [path, workspaceId, computer.ownerId, computer.deviceId],
  )
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const retention = useQuery({
    queryKey: [...base, 'retention'],
    queryFn: () => workspaceRetention(teamId, sessionId),
    enabled: !detailsOnly && Boolean(projectId),
    refetchInterval: 4000,
    retry: false,
  })
  const retained =
    detailsOnly?.retained ?? Boolean(retention.data && retention.data.state !== 'ready')
  const activeTab = detailsOnly ? null : retained ? 'changes' : tab

  const layout = useQuery({
    queryKey: [...base, 'repositories'],
    queryFn: () => workspaceRepositories(teamId, sessionId),
    enabled: !detailsOnly,
    retry: false,
    staleTime: 5_000,
  })
  const repositories = layout.data?.repositories ?? []
  const currentRepository =
    repositories.find((row) => row.relativePath === selectedRepository)?.relativePath ??
    repositories[0]?.relativePath
  const terminalRepository =
    !tab || tab === 'files' ? undefined : tab === 'actions' ? actionRepository : currentRepository
  const pending = useQuery({
    queryKey: [...base, 'operation'],
    queryFn: () => workspacePendingOperation(teamId, sessionId),
    refetchInterval: 4_000,
    retry: false,
  })
  const promote = async () => {
    setPromoting(true)
    try {
      await promoteWorkspaceScratch(teamId, sessionId, promoteName?.trim() || undefined)
      await client.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
      await client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
      applyChange(client, { teamId, sessionId })
      toast.success(t('Project created from scratch folder'))
      setPromoteName(null)
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setPromoting(false)
    }
  }
  const reconcile = async (operationId: string) => {
    setChecking(true)
    try {
      const result = await reconcileWorkspaceOperation(teamId, operationId)

      if (result.status === 'succeeded') toast.success(t('Operation confirmed'))
      else if (result.status === 'failed')
        toast.error(t('The operation failed. Check the workspace before trying again.'))
      else toast.info(t('The computer has not confirmed the operation yet.'))
      void client.invalidateQueries({ queryKey: base })
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setChecking(false)
    }
  }

  return {
    teamId,
    sessionId,
    path,
    projectId,
    workspaceId,
    scratch,
    onReference,
    projectFork,
    parentSessionId,
    canFork,
    onOpenSession,
    onOpenSideSession,
    onOpenLink,
    detailsOnly,
    fork,
    setFork,
    tab,
    setTab,
    selection,
    setSelection,
    checking,
    promoting,
    promoteName,
    setPromoteName,
    terminal,
    setTerminal,
    setSelectedRepository,
    actionRepository,
    setActionRepository,
    binding,
    retention,
    retained,
    activeTab,
    layout,
    repositories,
    currentRepository,
    terminalRepository,
    pending,
    promote,
    reconcile,
  }
}

export type ProjectWorkspaceModel = ReturnType<typeof useProjectWorkspace>
