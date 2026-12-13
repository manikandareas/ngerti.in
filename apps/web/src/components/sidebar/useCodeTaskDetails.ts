import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { workspaceBindingKey } from '../../api/workspace-binding'
import type { AgentConversation } from '../../api'
import type { WorkspaceGit, WorkspaceStatus } from '../../lib/projectWorkspace'

type TaskDetail = { branch?: string; count?: number; truncated?: boolean; model?: string }

// Only project panels already visited know the checked-out branch, file count
// and effective model. Read that snapshot without polling a host per row.
export function useCodeTaskDetails(teamId: string) {
  const cache = useQueryClient().getQueryCache()
  const [revision, bump] = useState(0)

  useEffect(
    () =>
      cache.subscribe((event) => {
        const key = event.query.queryKey

        if (
          key[0] !== 'project-workspace' ||
          key[1] !== teamId ||
          key[3] !== 'binding' ||
          (key[5] !== 'git' && key[5] !== 'session-status')
        )
          return
        if (
          event.type === 'removed' ||
          (event.type === 'updated' &&
            (event.action.type === 'success' || event.action.type === 'error'))
        )
          bump((old) => old + 1)
      }),
    [cache, teamId],
  )

  return useMemo(() => {
    const rows = new Map<string, TaskDetail>()
    const snapshots = cache
      .findAll({ queryKey: ['project-workspace', teamId] })
      .filter(
        (row) =>
          row.state.status === 'success' &&
          row.queryKey[3] === 'binding' &&
          (row.queryKey[5] === 'git' || row.queryKey[5] === 'session-status'),
      )
      .sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt)

    for (const { queryKey, state } of snapshots) {
      const key = JSON.stringify([queryKey[2], queryKey[4]])
      const detail = rows.get(key) ?? {}

      if (queryKey[5] === 'session-status') {
        const status = state.data as WorkspaceStatus

        if (status.host.state === 'access') {
          rows.delete(key)
          continue
        }
        detail.model = status.pick.model
      } else {
        const git = state.data as WorkspaceGit

        if (!git.available) continue
        detail.branch = git.branch
        detail.count = git.files.length
        detail.truncated = git.truncated
      }
      rows.set(key, detail)
    }

    return (task?: AgentConversation) => {
      const workspace = task?.workspace

      if (!task?.isOwner || !workspace?.computer) return
      const binding = workspaceBindingKey({
        computer: workspace.computer,
        path: workspace.path,
        workspaceId: workspace.workspaceId,
      })

      return rows.get(JSON.stringify([task.sessionId, binding]))
    }
  }, [cache, teamId, revision])
}
