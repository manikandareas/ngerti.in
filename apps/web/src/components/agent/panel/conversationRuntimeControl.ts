import type { SessionRuntimeContext } from './sessionRuntimeContext'
import { useMemo, useRef, useState } from 'react'
import { api } from '../../../api'
import { t } from '../../../i18n/index.ts'
import { localAgentMoveWarning, moveNotice } from '../../../lib/localAgentSharing'
import { boundApiKeyAgent } from '../../../lib/providerPresentation'
import { AGENT_PROVIDER } from '../../../types/runtime'
import { toast } from '../../ui/toast'
import type { ProjectMoveDestination, ProjectMoveRequest } from '../../../api/agent-types'
import type { PanelViewCtx } from './ctx'
import type { RuntimeControl } from './RuntimeSelector'
import type { RuntimeInstance } from '../../../types/runtime'

import { useRuntimeMove } from './useRuntimeMove.ts'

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
  } = useRuntimeMove(c)

  // Explain host trust, and who would lose reply, before a move.
  const [pendingMove, setPendingMove] = useState<{
    target: RuntimeInstance
    projectDestination?: ProjectMoveDestination
    notice: string
    revision?: string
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
    const connection = connections?.find((key) => key.connectionId === connectionId)
    const keyed = host && connectionId ? boundApiKeyAgent(host, connection) : undefined
    const reason = host?.chat?.keys.find((key) => key.connectionId === connectionId)?.blocked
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
        canManageKey: connection?.canManage || (isTeamAdmin && !connection),
        modelUnavailable: reason === 'model_unavailable' || reason === 'models_required',
        needsCatalog: reason === 'catalog_unavailable',
      },
      options: runtimeInstances.flatMap((instance) => {
        if (instance === host) return [keyed ?? host]
        if (connectionId && instance.chat)
          return instance.chat.keys.some((key) => key.connectionId === connectionId && !key.blocked)
            ? [instance]
            : []

        return instance.chat?.blocked === 'key_required' ? [] : [instance]
      }),
      ...(canMove && {
        onSelect: (runtimeId: string, access) => {
          if (moving || moveInFlight.current) return
          setPendingMove(null)
          moveCheck.current = null
          const target = runtimeInstances.find((instance) => instance.id === runtimeId)

          if (!target) return
          const hostTrust = localAgentMoveWarning(target, access, c.currentUser?.id)

          const request = api.agentCheckConversationMove(sessionId, teamId, runtimeId)

          moveCheck.current = request
          void request
            .then((check) => {
              if (moveCheck.current !== request) return
              const warning = moveNotice(target, hostTrust, check)
              const impact = check.impact

              if (impact?.unchanged && !check.projectDestination) return
              const source =
                impact?.billing === 'org'
                  ? t('Team API key')
                  : impact?.billing === 'personal'
                    ? t('Personal API key')
                    : impact?.billing === 'api'
                      ? t('API key')
                      : t('Runtime account')
              const notice = impact
                ? [
                    [impact.from ?? current?.label, '→', impact.to].filter(Boolean).join(' '),
                    [source, impact.account, impact.computer].filter(Boolean).join(' · '),
                    t(
                      'Recent history goes to the new session on your next message. Files stay on the original computer.',
                    ),
                    impact.children
                      ? t('Existing child Tasks keep their computers ({count}).', {
                          count: impact.children,
                        })
                      : undefined,
                    impact.routines
                      ? t('Review scheduled work after switching ({count} active).', {
                          count: impact.routines,
                        })
                      : undefined,
                    warning,
                  ]
                    .filter(Boolean)
                    .join('\n')
                : tab?.workspace?.projectId
                  ? [
                      warning,
                      t(
                        'Use {name} for future turns. This starts a new session with recent conversation history. Any linked billing connection must be compatible. Otherwise the selected runtime account applies. No prompt is sent by moving.',
                        { name: target.label },
                      ),
                    ]
                      .filter(Boolean)
                      .join(' ')
                  : (warning ??
                    t(
                      'This starts a new session with recent history. Files stay on the original computer.',
                    ))

              setPendingMove({
                target,
                notice,
                revision: impact?.revision,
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
                  const moved = await move(
                    pendingMove.target.id,
                    pendingMove.grant,
                    request,
                    pendingMove.revision,
                  )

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
                  void move(
                    pendingMove.target.id,
                    pendingMove.grant,
                    undefined,
                    pendingMove.revision,
                  )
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
