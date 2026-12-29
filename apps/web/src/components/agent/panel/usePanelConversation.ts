import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { api } from '../../../api'
import { useCloud } from '../../../api/cloud'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { track } from '../../../lib/analytics'
import {
  cancelWorkspacePreparation,
  retryWorkspacePreparation,
  workspacePreparation,
  workspaceRetention,
  workspaceBindingQueryKey,
  workspaceQueryKey,
} from '../../../lib/projectWorkspace'
import { toast } from '../../ui/toast'

import { hidingRetracted, sentHistory } from './composerRecall'
import { useConversationRuntimeControl } from './conversationRuntimeControl'
import { canEditMessage } from './messageEdit'
import { ownsPermissionMode } from './permissionModeMenu'
import { planAccount } from './planAccount.ts'
import { useQueuedShareApproval } from './queuedShareApproval'
import { serverHasConversation } from './sessionActions'
import { useFailedTurnRetry } from './turnRetryContext'
import { useTurnFailureActions } from './useTurnFailureActions'
import { useViewOnlyNotice } from './useViewOnlyNotice'

import type { PanelViewCtx } from './ctx'
import type { Message } from './model'

function usePlanAccount(c: PanelViewCtx) {
  const teamId = c.activeTab?.workspace?.projectId ? undefined : c.teamId
  const { data: cloud } = useCloud(teamId)

  return useMemo(() => (teamId ? planAccount(cloud) : undefined), [cloud, teamId])
}

export function usePanelConversation({ c }: { c: PanelViewCtx }) {
  const {
    activePlanCanAct,
    activeTab,
    authorizationContextValue,
    bypassBySession,
    conversationDropRef,
    dockCurrentSession,
    focusComposerOnOpen,
    forkConversation,
    onDockToSidebar,
    handleMessageFeedback,
    handleRejectPlan,
    isSidebarMode,
    isTeamAdmin,
    loadEarlierMessages,
    onOpenNgertiinLink,
    onOpenAgentSettings,
    onPromptConsumed,
    pendingPromptReady,
    removeQueued,
    retractLatest,
    steerQueued,
    resumePermissionTurn,
    selectBypassMode,
    sendInActive,
    stopActive,
    switchingConversation,
    teamId,
    url,
    variant,
    visibleConversationCredentialSelector,
  } = c
  const plan = usePlanAccount(c)
  const { runtimeControl: conversationControl } = useConversationRuntimeControl(c, plan)
  const { runtimeControl, queuedApproval } = useQueuedShareApproval(conversationControl, activeTab)
  const readOnlyNotice = useViewOnlyNotice(c)
  const questions = c.openQuestions
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)
  const [retryingWorkspace, setRetryingWorkspace] = useState(false)
  const [stoppingWorkspace, setStoppingWorkspace] = useState(false)
  const preparation = useQuery({
    queryKey: [...workspaceQueryKey(teamId ?? '', activeTab?.sessionId ?? ''), 'preparation'],
    queryFn: () => workspacePreparation(teamId!, activeTab!.sessionId),
    enabled: Boolean(
      c.visible &&
      teamId &&
      (activeTab?.workspace?.projectId || activeTab?.workspace?.scratchId) &&
      activeTab.workspace.state &&
      activeTab.workspace.state !== 'ready',
    ),
    refetchInterval: 2_000,
    retry: false,
  })
  const codeHost = useCodeHost()
  const workspace = codeHost?.workspace
  const binding =
    workspace && workspace.sessionId === activeTab?.sessionId ? workspace.binding : undefined
  const workspaceKey =
    binding && teamId && activeTab
      ? workspaceBindingQueryKey(teamId, activeTab.sessionId, binding)
      : workspaceQueryKey(teamId ?? '', activeTab?.sessionId ?? '')
  const retention = useQuery({
    queryKey: [...workspaceKey, 'retention'],
    queryFn: () => workspaceRetention(teamId!, activeTab!.sessionId),
    enabled: Boolean(c.visible && teamId && activeTab?.workspace?.projectId && !activeTab.foreign),
    refetchInterval: binding ? false : 4_000,
    retry: false,
  })
  const workspaceRetained = Boolean(retention.data && retention.data.state !== 'ready')
  const preparing = preparation.data?.setupProgress
  const setupOperation = preparation.data?.setupOperation
  const preparationState =
    activeTab?.workspace?.state === 'ready'
      ? 'ready'
      : (preparation.data?.state ?? activeTab?.workspace?.state)
  const stopUnconfirmed =
    setupOperation?.status === 'unknown' && Boolean(setupOperation.cancelRequestedAt)
  const stopPreparation = async () => {
    if (!teamId || !activeTab) return
    setStoppingWorkspace(true)
    try {
      if (activeTab.streaming) stopActive()
      else await cancelWorkspacePreparation(teamId, activeTab.sessionId)
      await preparation.refetch()
    } catch (error) {
      toast.apiError(t('Could not stop preparation'), error)
    } finally {
      setStoppingWorkspace(false)
    }
  }
  const retryPreparation = async () => {
    if (!teamId || !activeTab?.messages[0]) return
    setRetryingWorkspace(true)
    try {
      await retryWorkspacePreparation(teamId, activeTab.sessionId)
      await c.dispatchTurn(
        activeTab.id,
        '',
        [],
        undefined,
        undefined,
        undefined,
        activeTab.messages[0].id,
      )
    } catch (error) {
      toast.apiError(t('Could not retry preparation'), error)
    } finally {
      setRetryingWorkspace(false)
    }
  }
  const { agentMenu, turnSwitch } = useTurnFailureActions(c, runtimeControl)
  // A card answers while its conversation has an open question, whatever the composer replies to.
  const canReply = activeTab !== null && !activeTab.readOnly && Boolean(questions?.length)
  // The fork needs the chat stored on the server; each message is then gated on its author.
  const editableSessionId =
    codeHost && activeTab && !activeTab.readOnly && !activeTab.unsaved ? activeTab.sessionId : undefined
  const foreignChat = Boolean(activeTab?.foreign)
  const currentUserId = useCurrentUser()?.id
  const activeMessages = activeTab?.messages
  const history = useMemo(
    () => sentHistory(activeMessages ?? [], currentUserId, foreignChat),
    [activeMessages, currentUserId, foreignChat],
  )
  const shownTab = useMemo(() => activeTab && hidingRetracted(activeTab), [activeTab])
  const turnRetry = useFailedTurnRetry(activeTab, currentUserId, foreignChat, sendInActive)
  // Every message in the transcript receives these handlers. Stable identities
  // keep the messages memoized when this page renders again — opening the dock,
  // a background refresh — instead of rendering the whole transcript each time.
  const fork = useStableCallback(forkConversation)
  // The backend wakes the agent once the approval completes the plan's gate.
  const approvePlan = useStableCallback((planId: string) => {
    if (activeTab?.readOnly) return
    track('agent_plan_approved', { plan_id: planId, surface: 'inline_card' })
    void api.agentUpdatePlan(planId, { status: 'approved' }, teamId).catch((err: unknown) => {
      console.warn('[plan] failed to mark approved', err)
      toast.apiError(t('Could not approve plan'), err, {
        fallback: t('The plan was not approved. Please try again.'),
      })
    })
  })
  const rejectPlan = useStableCallback(
    (planId: string, reason: string, mode: 'revise' | 'delete') => {
      void handleRejectPlan(planId, reason, mode, 'the plan')
    },
  )
  const editMessage = useMemo(
    () =>
      editableSessionId
        ? {
            allowed: (message: Message) => canEditMessage(message, currentUserId, foreignChat),
            edit: (messageId: string, text: string) =>
              void fork(editableSessionId, { messageId, text }),
          }
        : undefined,
    [currentUserId, editableSessionId, foreignChat, fork],
  )
  const modelSession =
    activeTab?.sessionId && !activeTab.foreign && teamId && serverHasConversation(activeTab)
      ? {
          sessionId: activeTab.sessionId,
          teamId,
          runtimeId: activeTab.runtimeId,
          providerConnectionId: activeTab.providerConnectionId,
        }
      : undefined
  // Only the owner decides who has access, so only they are offered an invite
  // for the teammates they mention.
  const inviteSessionId = activeTab?.foreign ? undefined : activeTab?.sessionId
  // Undefined until the task's own mode is known, never a default before it.
  const bypassControl =
    activeTab && ownsPermissionMode(activeTab)
      ? { active: bypassBySession[activeTab.sessionId], onSelect: selectBypassMode }
      : undefined

  const showWorkspaceStatusBar = Boolean(
    (activeTab?.workspace?.projectId || activeTab?.workspace?.scratchId) &&
    (workspaceRetained ||
      stopUnconfirmed ||
      ['preparing', 'failed', 'cancelled'].includes(preparationState ?? '')),
  )

  return {
    c,
    activePlanCanAct,
    activeTab,
    authorizationContextValue,
    conversationDropRef,
    dockCurrentSession,
    focusComposerOnOpen,
    onDockToSidebar,
    handleMessageFeedback,
    isSidebarMode,
    isTeamAdmin,
    loadEarlierMessages,
    onOpenNgertiinLink,
    onOpenAgentSettings,
    onPromptConsumed,
    pendingPromptReady,
    removeQueued,
    retractLatest,
    steerQueued,
    resumePermissionTurn,
    sendInActive,
    stopActive,
    switchingConversation,
    teamId,
    url,
    variant,
    visibleConversationCredentialSelector,
    runtimeControl,
    queuedApproval,
    readOnlyNotice,
    questions,
    composer,
    setComposer,
    retryingWorkspace,
    stoppingWorkspace,
    retention,
    workspaceRetained,
    preparing,
    setupOperation,
    preparationState,
    stopUnconfirmed,
    stopPreparation,
    retryPreparation,
    agentMenu,
    turnSwitch,
    canReply,
    history,
    shownTab,
    turnRetry,
    approvePlan,
    rejectPlan,
    editMessage,
    modelSession,
    inviteSessionId,
    bypassControl,
    showWorkspaceStatusBar,
  }
}

export type PanelConversationModel = ReturnType<typeof usePanelConversation>
