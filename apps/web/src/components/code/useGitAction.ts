import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error.ts'
import { t } from '../../i18n'
import { mutateWorkspaceGit, workspaceBindingQueryKey } from '../../lib/projectWorkspace'
import { toast } from '../ui/toast'

import type { GitAction, WorkspaceBinding } from '../../lib/projectWorkspace'

/** Runs one Git change against the reviewed revision, then refreshes the checkout's queries. */
export function useGitAction(
  teamId: string,
  sessionId: string,
  binding: WorkspaceBinding,
  repository?: string,
) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const run = async (action: GitAction, revision: string, done = t('Git updated')) => {
    setBusy(true)
    try {
      await mutateWorkspaceGit(
        teamId,
        sessionId,
        action,
        crypto.randomUUID(),
        repository,
        binding,
        revision,
      )
      toast.success(done)

      return true
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)

      return false
    } finally {
      setBusy(false)
      void client.invalidateQueries({
        queryKey: workspaceBindingQueryKey(teamId, sessionId, binding),
      })
    }
  }

  return { busy, run }
}
