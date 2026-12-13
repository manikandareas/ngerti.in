import { useQuery, skipToken } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { t } from '../../i18n'
import { workspaceBindingQueryKey, workspaceStatus } from '../../lib/projectWorkspace'
import type { AgentConversation } from '../../api'
import type { WorkspaceBinding, WorkspaceStatus } from '../../lib/projectWorkspace'

export type UsageScope = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  task: AgentConversation
}

export function useCodeStatus(scope: UsageScope | undefined, active = true) {
  const enabled = !!scope?.task.isOwner && active
  const query = useQuery({
    queryKey: scope
      ? [
          ...workspaceBindingQueryKey(scope.teamId, scope.sessionId, scope.binding),
          'session-status',
        ]
      : ['session-status', 'inactive'],
    queryFn: scope
      ? () => workspaceStatus(scope.teamId, scope.sessionId, scope.binding)
      : skipToken,
    enabled,
    retry: false,
    refetchInterval: enabled ? (scope?.task.activeRun ? 10_000 : 30_000) : false,
    staleTime: 5_000,
  })
  const { refetch } = query
  const updated = scope?.task.transcriptUpdatedAt ?? scope?.task.lastActiveAt
  const sessionId = scope?.sessionId
  const running = !!scope?.task.activeRun
  const previous = useRef({ sessionId, updated, running })

  useEffect(() => {
    const last = previous.current

    previous.current = { sessionId, updated, running }
    if (
      enabled &&
      sessionId === last.sessionId &&
      !running &&
      (last.running || last.updated !== updated)
    )
      void refetch({ cancelRefetch: false })
  }, [refetch, updated, sessionId, enabled, running])

  return query
}

export const numeric = (value?: number) =>
  value === undefined ? t('Unknown') : value.toLocaleString()
export const cost = (value?: number) =>
  value === undefined
    ? t('Cost unknown')
    : value > 0 && value < 0.0001
      ? '< $0.0001'
      : '$' + value.toFixed(4)

export function health(host: WorkspaceStatus['host']) {
  if (host.state === 'access') return t('Computer access required')
  if (host.state === 'offline') return t('Computer offline')

  return host.exec ? t('Connected') : t('Workspace tools unavailable')
}

export type CodeStatusQuery = ReturnType<typeof useCodeStatus>
