import type { SessionRuntimeContext } from './sessionRuntimeContext'
import { useCallback, useMemo, useRef, useState } from 'react'
import { api } from '../../../api'
import { decideErrorToast } from '../../../api/errors'
import { useProviderConnections } from '../../../hooks/useProviderConnections'
import { t } from '../../../i18n/index.ts'
import { agentAvatarPick } from '../../../lib/agentAvatarChoices.ts'
import { localAgentMoveWarning, moveNotice } from '../../../lib/localAgentSharing'
import { boundApiKeyAgent } from '../../../lib/providerPresentation'
import { AGENT_PROVIDER } from '../../../types/runtime'
import { toast } from '../../ui/toast'
import type { ProjectMoveDestination, ProjectMoveRequest } from '../../../api/agent-types'
import type { PanelViewCtx } from './ctx'
import type { RuntimeControl } from './RuntimeSelector'
import type { RuntimeInstance } from '../../../types/runtime'

/** The runtime chip in an open conversation's composer: names the agent the
 *  conversation runs on, and lists the others — picking one moves it there. */
export function useConversationRuntimeControl(c: PanelViewCtx): {
  runtimeControl: RuntimeControl | undefined
} {
  return {
    runtimeControl: useSessionRuntimeControl({
      ...c,
      update: (patch) =>
        c.setTabs((previous) =>
          previous.map((entry) => (entry.id === c.activeTab?.id ? { ...entry, ...patch } : entry)),
        ),
    }),
  }
}

/** Shared move flow for a Task and its Bot chat, including host-trust confirmation. */
export function useSessionRuntimeControl(c: SessionRuntimeContext): RuntimeControl | undefined {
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
  const { data: connections, isFetching: checkingConnection } = useProviderConnections(
    connectionId && !tab?.readOnly ? teamId : undefined,
    connectionId,
  )

  const move = useCallback(
    async (runtimeId: string, grantComputerUse?: boolean, projectMove?: ProjectMoveRequest) => {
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

  // Explain host trust, and who would lose reply, before a move.
  const [pendingMove, setPendingMove] = useState<{
    target: RuntimeInstance
    projectDestination?: ProjectMoveDestination
    notice: string
    docs: boolean
    grant: boolean
    sessionId: string
    teamId: string
  } | null>(null)
  const moveCheck = useRef<ReturnType<typeof api.agentCheckConversationMove> | null>(null)

  const runtimeControl = useMemo<RuntimeControl | undefined>(() => {
    if (!sessionId || !teamId || tab?.readOnly) return
    // A teammate's conversation: its agent's state and fixes, nothing to pick, as only its
    // owner can move it.
    const canMove = !tab?.foreign
    const host = runtimeInstances.find((instance) => instance.id === tab?.runtimeId)
    const keyed =
      host && connectionId
        ? boundApiKeyAgent(
            host,
            connections?.find((key) => key.connectionId === connectionId),
          )
        : undefined
    const current = keyed ?? host
    const keyState =
      connectionId && host && !keyed ? (checkingConnection ? 'checking' : 'unavailable') : undefined
    const quotas = connectionId ? new Map(runtimeQuotas) : undefined

    if (quotas && host) quotas.delete(host.id)

    return {
      teamId,
      sessionId,
      canUpdateTeamAgents: isTeamAdmin,
      value: {
        id: tab?.runtimeId,
        provider,
        label: current?.label ?? tab?.runtimeLabel ?? AGENT_PROVIDER[provider].label,
        status: current?.status,
        keyState,
      },
      options: keyed
        ? runtimeInstances.map((instance) => (instance === host ? keyed : instance))
        : runtimeInstances,
      ...(canMove && {
        onSelect: (runtimeId: string, access) => {
          if (moving || moveInFlight.current) return
          setPendingMove(null)
          moveCheck.current = null
          const target = runtimeInstances.find((instance) => instance.id === runtimeId)

          if (!target) return void move(runtimeId)
          const hostTrust = localAgentMoveWarning(target, access, c.currentUser?.id)

          const request = api.agentCheckConversationMove(sessionId, teamId, runtimeId)

          moveCheck.current = request
          void request
            .then((check) => {
              if (moveCheck.current !== request) return
              const warning = moveNotice(target, hostTrust, check)
              const notice = tab?.workspace?.projectId
                ? [
                    warning,
                    t(
                      'Use {name} for future turns. This starts a new session with recent conversation history. Any linked billing connection must be compatible. Otherwise the selected runtime account applies. No prompt is sent by moving.',
                      { name: target.label },
                    ),
                  ]
                    .filter(Boolean)
                    .join(' ')
                : warning

              if (!notice && !check.projectDestination) return void move(runtimeId)
              setPendingMove({
                target,
                notice: notice ?? '',
                projectDestination: check.projectDestination,
                docs: hostTrust !== undefined,
                grant: check.canGrant && check.losing.length > 0,
                sessionId,
                teamId,
              })
            })
            .catch((cause) => {
              if (moveCheck.current === request)
                toast.apiError(t('Could not check the destination runtime'), cause)
            })
        },
      }),
      selectDisabled: tab?.streaming || moving,
      quotas: quotas ?? runtimeQuotas,
      unavailable:
        keyState === 'unavailable' ||
        (!runtimeInstancesLoading && !runtimeInstancesError && current?.status !== 'active'),
      loading: runtimeInstancesLoading,
      error: runtimeInstancesError,
      onSettings: onOpenAgentSettings,
      ...(pendingMove?.sessionId === sessionId && pendingMove.teamId === teamId
        ? pendingMove.projectDestination
          ? {
              projectMove: {
                teamId,
                targetLabel: pendingMove.target.label,
                destination: pendingMove.projectDestination,
                notice: pendingMove.notice,
                onMove: async (request: ProjectMoveRequest) => {
                  const moved = await move(pendingMove.target.id, pendingMove.grant, request)

                  if (moved) setPendingMove(null)

                  return moved
                },
                onCancel: () => setPendingMove(null),
              },
            }
          : {
              confirm: {
                title: t('Move to {name}?', { name: pendingMove.target.label }),
                description: pendingMove.notice,
                sharedComputerDocs: pendingMove.docs,
                confirmLabel: t('Move'),
                onConfirm: () => {
                  setPendingMove(null)
                  void move(pendingMove.target.id, pendingMove.grant)
                },
                onCancel: () => setPendingMove(null),
              },
            }
        : {}),
    }
  }, [
    checkingConnection,
    connectionId,
    connections,
    pendingMove,
    c.currentUser?.id,
    move,
    moving,
    provider,
    sessionId,
    tab,
    teamId,
    isTeamAdmin,
    runtimeInstances,
    runtimeInstancesLoading,
    runtimeInstancesError,
    runtimeQuotas,
    onOpenAgentSettings,
  ])

  return runtimeControl
}
