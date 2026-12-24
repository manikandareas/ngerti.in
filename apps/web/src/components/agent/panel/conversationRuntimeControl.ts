import { useMemo, useRef, useState } from 'react'

import { api } from '../../../api'
import { t } from '../../../i18n/index.ts'
import { localAgentMoveWarning, moveNotice } from '../../../lib/localAgentSharing'
import { boundApiKeyAgent, managedAgent } from '../../../lib/providerPresentation'
import { AGENT_PROVIDER } from '../../../types/runtime'
import { toast } from '../../ui/toast'

import { useRuntimeMove } from './useRuntimeMove.ts'

import type { PanelViewCtx } from './ctx'
import type { RuntimeControl } from './RuntimeSelector'
import type { RuntimeTab, SessionRuntimeContext } from './sessionRuntimeContext'
import type { ConversationMoveCheck, ProjectMoveDestination } from '../../../api/agent-types'
import type { RuntimeInstance } from '../../../types/runtime'

type RuntimeMove = ReturnType<typeof useRuntimeMove>

type PendingMove = {
  target: RuntimeInstance
  projectDestination?: ProjectMoveDestination
  notice: string
  revision?: string
  docs: boolean
  grant: boolean
  sessionId: string
  teamId: string
}

/** The runtime a conversation is bound to, named by its API key when it runs on one. */
function boundRuntime(
  tab: RuntimeTab,
  runtimeInstances: RuntimeInstance[],
  connections: RuntimeMove['connections'],
  checking: boolean,
) {
  const connectionId = tab.providerConnectionId
  const host = runtimeInstances.find((instance) => instance.id === tab.runtimeId)
  const connection = connections?.find((key) => key.connectionId === connectionId)
  const keyed =
    host && connectionId
      ? (managedAgent(host, connectionId) ?? boundApiKeyAgent(host, connection))
      : undefined
  const missing: 'checking' | 'unavailable' = checking ? 'checking' : 'unavailable'

  return {
    host,
    connection,
    current: keyed ?? host,
    keyState: connectionId && host && !keyed ? missing : undefined,
    blocked: host?.chat?.keys.find((key) => key.connectionId === connectionId)?.blocked,
  }
}

function runtimeValue(
  tab: RuntimeTab,
  { connection, current, keyState, blocked }: ReturnType<typeof boundRuntime>,
  provider: RuntimeInstance['provider'],
  isTeamAdmin: boolean,
): RuntimeControl['value'] {
  return {
    id: tab.runtimeId,
    provider,
    label: current?.label ?? tab.runtimeLabel ?? AGENT_PROVIDER[provider].label,
    status: current?.status,
    keyState,
    connectionId: tab.providerConnectionId,
    canManageKey: !current?.apiKeyOf?.managed && (connection ? connection.canManage : isTeamAdmin),
    modelUnavailable: blocked === 'model_unavailable' || blocked === 'models_required',
    needsCatalog: blocked === 'catalog_unavailable',
  }
}

/** Whether a conversation on this connection, if it has one, can move to a runtime. */
function canRun({ chat }: RuntimeInstance, connectionId: string | undefined) {
  if (connectionId && chat)
    return chat.keys.some((key) => key.connectionId === connectionId && !key.blocked)

  return chat?.blocked !== 'key_required'
}

function billingSource(billing: NonNullable<ConversationMoveCheck['impact']>['billing']) {
  if (billing === 'org') return t('Team API key')
  if (billing === 'personal') return t('Personal API key')

  return billing === 'api' ? t('API key') : t('Runtime account')
}

/** What a move changes, for its confirmation. */
function moveDescription(
  { impact }: ConversationMoveCheck,
  warning: string | undefined,
  target: RuntimeInstance,
  from: string | undefined,
  tab: RuntimeTab,
) {
  if (impact)
    return [
      [impact.from ?? from, '→', impact.to].filter(Boolean).join(' '),
      [billingSource(impact.billing), impact.account, impact.computer].filter(Boolean).join(' · '),
      t(
        'Recent history goes to the new session on your next message. Files stay on the original computer.',
      ),
      impact.children
        ? t('Existing child Tasks keep their computers ({count}).', { count: impact.children })
        : undefined,
      impact.routines
        ? t('Review scheduled work after switching ({count} active).', { count: impact.routines })
        : undefined,
      warning,
    ]
      .filter(Boolean)
      .join('\n')
  if (!tab.workspace?.projectId)
    return (
      warning ??
      t('This starts a new session with recent history. Files stay on the original computer.')
    )
  const terms = t(
    'Use {name} for future turns. This starts a new session with recent conversation history. Any linked billing connection must be compatible. Otherwise the selected runtime account applies. No prompt is sent by moving.',
    { name: target.label },
  )

  return [warning, terms].filter(Boolean).join(' ')
}

/** The dialog a checked move waits in: a project's checkout to choose, or a go-ahead. */
function pendingMoveDialog(
  pending: PendingMove,
  move: RuntimeMove['move'],
  close: () => void,
): Pick<RuntimeControl, 'projectMove' | 'confirm'> {
  const { target, grant, revision, notice, projectDestination } = pending

  if (projectDestination)
    return {
      projectMove: {
        teamId: pending.teamId,
        targetLabel: target.label,
        destination: projectDestination,
        notice,
        onMove: async (request) => {
          const moved = await move(target.id, grant, request, revision)

          if (moved) close()

          return moved
        },
        onCancel: close,
      },
    }

  return {
    confirm: {
      title: t('Move to {name}?', { name: target.label }),
      description: notice,
      sharedComputerDocs: pending.docs,
      confirmLabel: t('Move'),
      onConfirm: () => {
        close()
        void move(target.id, grant, undefined, revision)
      },
      onCancel: close,
    },
  }
}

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
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null)
  const moveCheck = useRef<ReturnType<typeof api.agentCheckConversationMove> | null>(null)

  const runtimeControl = useMemo<RuntimeControl | undefined>(() => {
    if (!tab || !sessionId || !teamId || tab.readOnly) return
    // A teammate's conversation: its agent's state and fixes, nothing to pick, as only its
    // owner can move it.
    const canMove = !tab.foreign
    const bound = boundRuntime(tab, runtimeInstances, connections, checkingConnection)
    const { host, current } = bound

    return {
      teamId,
      sessionId,
      canUpdateTeamAgents: isTeamAdmin,
      value: runtimeValue(tab, bound, provider, isTeamAdmin),
      options: runtimeInstances
        .filter((instance) => instance === host || canRun(instance, connectionId))
        .map((instance) => (instance === host && current ? current : instance)),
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
              const impact = check.impact

              if (impact?.unchanged && !check.projectDestination) return
              const warning = moveNotice(target, hostTrust, check)

              setPendingMove({
                target,
                notice: moveDescription(check, warning, target, current?.label, tab),
                revision: impact?.revision,
                projectDestination: check.projectDestination,
                docs: hostTrust !== undefined,
                grant: check.canGrant && check.losing.length > 0,
                sessionId,
                teamId,
              })
            })
            .catch((cause: unknown) => {
              if (moveCheck.current === request)
                toast.apiError(t('Could not check the destination runtime'), cause)
            })
        },
      }),
      selectDisabled: tab.streaming || moving,
      quotas: connectionId
        ? new Map([...runtimeQuotas].filter(([id]) => id !== host?.id))
        : runtimeQuotas,
      unavailable:
        bound.keyState === 'unavailable' ||
        (!runtimeInstancesLoading && !runtimeInstancesError && current?.status !== 'active'),
      loading: runtimeInstancesLoading,
      error: runtimeInstancesError,
      onSettings: onOpenAgentSettings,
      ...(pendingMove?.sessionId === sessionId &&
        pendingMove.teamId === teamId &&
        pendingMoveDialog(pendingMove, move, () => setPendingMove(null))),
    }
  }, [
    checkingConnection,
    connectionId,
    connections,
    pendingMove,
    c.currentUser?.id,
    move,
    moveInFlight,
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
