import { useCallback } from 'react'
import { useCodeHost } from '../../../app/workspace/code/CodeContext.ts'
import { api } from '../../../api.ts'
import { useCurrentUser } from '../../../hooks/useCurrentUser.ts'
import { useThisComputer } from '../../../hooks/useThisComputer.ts'
import { t } from '../../../i18n/index.ts'
import { toast } from '../../ui/toast.ts'
import { awaitListedAgent } from './awaitListedAgent.ts'
import { runStartChatWith } from './startChat.ts'
import type { PanelCtx } from './ctx'
import type { Message } from './model'
import type { TransferUploadPart } from './parts'

export type Acc = Pick<
  PanelCtx,
  | 'activeId'
  | 'credentialAccessRef'
  | 'credentialOptions'
  | 'defaultPermissionMode'
  | 'kubeContextRef'
  | 'lastCredentialSyncedRef'
  | 'newConversationRuntime'
  | 'newConversationSessionConfig'
  | 'newConversationProviderConnectionId'
  | 'newConversationCredentialAccess'
  | 'onOpenAgentSettings'
  | 'sendableCredentialAccess'
  | 'setActiveId'
  | 'setBypassBySession'
  | 'setTabs'
  | 'stoppedRunIdsRef'
  | 'syncTranscriptNow'
  | 'tabsRef'
  | 'teamId'
  | 'uploadingTabsRef'
  | 'urlRef'
>

export function useChatLaunch(acc: Acc) {
  const codeHost = useCodeHost()
  const currentUser = useCurrentUser()
  const projectComputer = useThisComputer()
  const {
    activeId,
    credentialAccessRef,
    credentialOptions,
    defaultPermissionMode,
    kubeContextRef,
    lastCredentialSyncedRef,
    newConversationRuntime,
    newConversationSessionConfig,
    newConversationProviderConnectionId,
    newConversationCredentialAccess,
    onOpenAgentSettings,
    sendableCredentialAccess,
    setActiveId,
    setBypassBySession,
    setTabs,
    stoppedRunIdsRef,
    syncTranscriptNow,
    tabsRef,
    teamId,
    uploadingTabsRef,
    urlRef,
  } = acc
  const startChatWith = useCallback(
    (
      prompt: string,
      initialMessage?: Message,
      // When the first message carries attachments, hold the agent
      // until the upload finalizes: the chat opens immediately with a loading
      // card, then `run` resolves the upload part and the stream starts.
      deferredUpload?: {
        messageId: string
        run: () => Promise<TransferUploadPart>
      },
    ): boolean => {
      const start = (runtime: typeof newConversationRuntime) =>
        runStartChatWith(
          {
            codeHost,
            currentUser,
            projectComputer,
            setBypassBySession,
            defaultPermissionMode,
            newConversationRuntime: runtime,
            newConversationSessionConfig,
            newConversationProviderConnectionId,
            newConversationCredentialAccess,
            credentialAccessRef,
            lastCredentialSyncedRef,
            setTabs,
            setActiveId,
            syncTranscriptNow,
            teamId,
            urlRef,
            kubeContextRef,
            uploadingTabsRef,
            onOpenAgentSettings,
          },
          prompt,
          initialMessage,
          deferredUpload,
        )

      if (!newConversationRuntime?.starting || !teamId) return start(newConversationRuntime)

      // A just-started local runtime is not in the team catalog yet: the send
      // is held until it is, and goes out then. If it never lists, the existing
      // toast says so.
      void awaitListedAgent(newConversationRuntime.id, () =>
        api.atlasListRuntimeInstances(teamId),
      ).then((listed) => {
        if (listed) start(listed)
        else
          toast.error(
            t('The local runtime is still starting'),
            t('Try again in a moment, or check User settings › This computer › Local runtime.'),
          )
      })

      // Held: the conversation this opens owns the draft once it can start.
      return true
    },
    [
      codeHost,
      currentUser,
      projectComputer,
      setBypassBySession,
      defaultPermissionMode,
      newConversationRuntime,
      newConversationSessionConfig,
      newConversationProviderConnectionId,
      newConversationCredentialAccess,
      credentialAccessRef,
      credentialOptions,
      lastCredentialSyncedRef,
      setTabs,
      setActiveId,
      syncTranscriptNow,
      teamId,
      urlRef,
      kubeContextRef,
      uploadingTabsRef,
      onOpenAgentSettings,
    ],
  )
  return {
    currentUser,
    activeId,
    credentialAccessRef,
    kubeContextRef,
    sendableCredentialAccess,
    setTabs,
    stoppedRunIdsRef,
    syncTranscriptNow,
    tabsRef,
    teamId,
    uploadingTabsRef,
    urlRef,
    startChatWith,
  }
}
