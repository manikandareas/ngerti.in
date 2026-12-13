import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import {
  mutateWorkspaceGit,
  workspaceGit,
  workspaceBindingQueryKey,
} from '../../../lib/projectWorkspace'
import { toast } from '../../ui/toast'
import type { GitAction, WorkspaceBinding } from '../../../lib/projectWorkspace'

export type GitPanelProps = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  repository?: string
  onReviewCommit: (commit: string) => void
}
export function useWorkspaceGit({ teamId, sessionId, binding, repository }: GitPanelProps) {
  const client = useQueryClient()
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const query = useQuery({
    queryKey: [...base, 'git', repository],
    queryFn: () => workspaceGit(teamId, sessionId, repository),
    refetchInterval: 7_000,
    retry: false,
  })
  const [message, setMessage] = useState('')
  const [branch, setBranch] = useState('')
  const [remote, setRemote] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{
    action: GitAction
    operationId: string
    revision: string
  } | null>(null)
  const [confirm, showConfirm] = useState<(GitAction & { revision: string }) | null>(null)
  const revision = query.data?.available ? query.data.revision : ''
  const setConfirm = (action: GitAction | null) =>
    showConfirm(action ? { ...action, revision } : null)
  const run = async (
    action: GitAction,
    operationId: string = crypto.randomUUID(),
    reviewed = revision,
  ) => {
    setBusy(true)
    setPending({ action, operationId, revision: reviewed })
    try {
      await mutateWorkspaceGit(
        teamId,
        sessionId,
        action,
        operationId,
        repository,
        binding,
        reviewed,
      )
      setPending(null)
      if (action.action === 'commit') setMessage('')
      if (action.action === 'refresh_default')
        void client.invalidateQueries({ queryKey: ['project-checkouts', teamId] })
      toast.success(t('Git updated'))
    } catch (error) {
      const info = atlasErrorInfo(error)

      toast.error(info.message)
      if (
        [
          'project_default_branch_unavailable',
          'project_operation_failed',
          'project_git_changed',
          'project_terminal_active',
          'project_operation_conflict',
          'project_checkout_dirty',
          'project_checkout_busy',
          'task_busy',
          'project_git_unavailable',
          'project_workspace_changed',
          'validation_error',
        ].includes(info.code ?? '')
      )
        setPending(null)
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: base })
    }
  }

  return {
    query,
    message,
    setMessage,
    branch,
    setBranch,
    remote,
    setRemote,
    busy,
    pending,
    confirm,
    revision,
    setConfirm,
    run,
  }
}
