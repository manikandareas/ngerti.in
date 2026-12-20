import type { SessionRuntimeContext } from './sessionRuntimeContext'
import { useCallback, useRef } from 'react'
import { api } from '../../../api'
import { decideErrorToast } from '../../../api/errors'
import { useProviderConnections } from '../../../hooks/useProviderConnections'
import { t } from '../../../i18n/index.ts'
import { agentAvatarPick } from '../../../lib/agentAvatarChoices.ts'
import { toast } from '../../ui/toast'
import type { ProjectMoveRequest } from '../../../api/agent-types'

export function useRuntimeMove(c: SessionRuntimeContext) {
  const {
    activeTab: tab,
    teamId,
    isTeamAdmin,
    runtimeInstances,
    runtimeInstancesLoading,
    runtimeInstancesError,
    runtimeQuotas,
    onOpenAgentSettings,
    refreshHistory,
    update: setTab,
  } = c
  const sessionId = tab?.sessionId
  const tabId = tab?.id
  const provider = tab?.agentRuntime ?? 'claude-code'
  const projectId = tab?.workspace?.projectId
  const moving = Boolean(tab?.movingTo)
  const moveInFlight = useRef(false)
  const connectionId = tab?.providerConnectionId
  const revision = connectionId
    ? runtimeInstances
        .find((item) => item.id === tab?.runtimeId)
        ?.chat?.keys.find((key) => key.connectionId === connectionId)?.revision
    : undefined
  const { data: connections, isFetching: checkingConnection } = useProviderConnections(
    connectionId && !tab?.readOnly ? teamId : undefined,
    connectionId,
    revision,
  )

  const move = useCallback(
    async (
      runtimeId: string,
      grantComputerUse?: boolean,
      projectMove?: ProjectMoveRequest,
      revision?: string,
    ) => {
      const target = runtimeInstances.find((instance) => instance.id === runtimeId)
      const bot = Boolean(sessionId && agentAvatarPick(sessionId))

      if (moving || moveInFlight.current) return
      if (!sessionId || !tabId || !teamId || !target) {
        console.warn('[agent] conversation move skipped', {
          sessionId,
          tabId,
          teamId,
          runtimeId,
          found: Boolean(target),
        })
        toast.error(
          bot ? t('Could not move this Bot') : t('Could not move this task'),
          bot ? t('This Bot is not ready to move.') : t('This task is not ready to move.'),
        )

        return
      }
      // The timeline shows a pending line from here until the move's own event
      // replaces it, so the result needs no toast of its own.
      moveInFlight.current = true
      setTab({ movingTo: target.label })
      try {
        if (projectId) {
          const { unsavedCodeFiles } = await import('../../code/unsavedCodeFiles')

          if ([...unsavedCodeFiles.keys()].some((key) => key.includes(sessionId))) {
            toast.error(t('Save or discard your edits before moving this Task.'))
            setTab({ movingTo: undefined })

            return
          }
        }
        const result = await api.agentMoveConversationRuntime(
          sessionId,
          teamId,
          runtimeId,
          grantComputerUse,
          projectMove,
          revision,
        )

        // Read the event back now rather than on the next catch-up poll.
        const detail = await api
          .agentGetConversation(sessionId, teamId, { tail: 1 })
          .catch(() => null)

        setTab({
          runtimeId: result.runtimeId,
          runtimeLabel: result.runtimeLabel,
          agentRuntime: result.agentRuntime,
          ...(detail
            ? {
                timelineEvents: detail.timelineEvents,
                workspace: detail.workspace,
                providerConnectionId: detail.providerConnectionId,
              }
            : result.workspace
              ? { workspace: result.workspace }
              : {}),
          movingTo: undefined,
        })
        if (result.workspace) {
          const [{ queryClient }, { queryKeys }, { rememberOpenedConversation }] =
            await Promise.all([
              import('../../../lib/query/client'),
              import('../../../lib/query/keys'),
              import('../../../lib/openedConversation'),
            ])
          const key = queryKeys.agentSessions(teamId)

          await queryClient.cancelQueries({ queryKey: key })
          queryClient.setQueryData<import('../../../api/agent-types').AgentConversation[]>(
            key,
            (rows) =>
              rows?.map((row) =>
                row.sessionId === sessionId
                  ? {
                      ...row,
                      workspace: result.workspace,
                      runtimeId: result.runtimeId,
                      agentRuntime: result.agentRuntime,
                      ...(detail && { providerConnectionId: detail.providerConnectionId }),
                    }
                  : row,
              ),
          )
          if (detail) rememberOpenedConversation(detail)
          void queryClient.invalidateQueries({ queryKey: key })
          void queryClient.invalidateQueries({ queryKey: ['project-workspace', teamId, sessionId] })
        }
        window.dispatchEvent(new Event('ngertiin:conversation-runtime-moved'))
        void refreshHistory()

        return true
      } catch (cause) {
        setTab({ movingTo: undefined })
        console.warn('[agent] conversation move failed', cause)
        if (decideErrorToast(cause).action === 'show') {
          toast.apiError(bot ? t('Could not move this Bot') : t('Could not move this task'), cause)
        } else {
          toast.error(
            bot ? t('Could not move this Bot') : t('Could not move this task'),
            t('The runtime did not accept the move. Check your connection and try again.'),
          )
        }
      } finally {
        moveInFlight.current = false
      }
    },
    [moving, refreshHistory, runtimeInstances, sessionId, setTab, tabId, teamId, projectId],
  )

  return {
    tab,
    teamId,
    isTeamAdmin,
    runtimeInstances,
    runtimeInstancesLoading,
    runtimeInstancesError,
    runtimeQuotas,
    onOpenAgentSettings,
    sessionId,
    provider,
    moving,
    moveInFlight,
    connectionId,
    connections,
    checkingConnection,
    move,
  }
}
