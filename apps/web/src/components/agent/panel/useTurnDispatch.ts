import { useCallback } from 'react'
import { t } from '../../../i18n/index.ts'
import { runtimeAllows, runtimeStateLabel } from '../../../lib/runtimeExecution.ts'
import { toast } from '../../ui/toast.ts'
import { makeAttachmentTurn } from './attachments.ts'
import { runDispatchTurn } from './dispatchTurn.ts'
import { HOME_TAB_ID } from './model.ts'
import { runtimeMayAcceptLater } from './queuedAutoSend.ts'
import { routeSend } from './sendRouting.ts'
import { fileNameFromPath } from './textUtils.ts'
import { useQueueActions } from './useQueueActions.ts'
import { useSteering } from './useSteering.ts'
import type { Message } from './model'
import type { AgentMessageMention } from '../../../api/agent-types'

import { useChatLaunch } from './useChatLaunch.ts'
import type { Acc } from './useChatLaunch.ts'

export function useTurnDispatch(acc: Acc) {
  const {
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
  } = useChatLaunch(acc)

  // Core "start a new turn in this specific tab" path. Shared by sendInActive
  // (the user typed and submitted while idle) and the queue-flush effect (a
  // follow-up parked during the previous turn is now ready to send). Reads the
  // tab fresh from the ref so it is safe to call against any tab, not just the
  // active one.
  //
  // Attachments: the user's message renders immediately with a
  // loading card; bytes stream Electron-main -> S3 in the background and the
  // turn only starts once the upload finalizes (the agent then pulls the files).
  const dispatchTurn = useCallback(
    (
      tabId: string,
      text: string,
      filePaths: string[],
      turnKind?: Message['turnKind'],
      questionId?: string,
      mentions?: AgentMessageMention[],
      retryWorkspaceMessageId?: string,
    ) =>
      runDispatchTurn(
        {
          currentUser,
          decisionReplyTo: questionId,
          teamId,
          tabsRef,
          uploadingTabsRef,
          setTabs,
          stoppedRunIdsRef,
          syncTranscriptNow,
          sendableCredentialAccess,
          credentialAccessRef,
          urlRef,
          kubeContextRef,
        },
        tabId,
        text,
        filePaths,
        turnKind,
        mentions,
        retryWorkspaceMessageId,
      ),
    [
      currentUser,
      teamId,
      tabsRef,
      uploadingTabsRef,
      setTabs,
      stoppedRunIdsRef,
      syncTranscriptNow,
      sendableCredentialAccess,
      credentialAccessRef,
      urlRef,
      kubeContextRef,
    ],
  )

  // A steer that cannot land goes out as a message, to wait its turn on the server.
  const sendSteering = useSteering({
    tabsRef,
    setTabs,
    teamId,
    currentUser,
    fallback: dispatchTurn,
  })

  // Reports whether the send took the draft. Every refusal below happens before
  // a message or queued entry exists, so the composer keeps the draft.
  const sendInActive = useCallback(
    (
      text: string,
      filePaths: string[] = [],
      turnKind?: Message['turnKind'],
      questionId?: string,
      mentions?: AgentMessageMention[],
      mode?: 'queue',
    ): boolean => {
      const trimmed = text.trim()

      if (!trimmed && filePaths.length === 0) return false
      if (filePaths.length > 0 && !teamId) {
        toast.error(t('No team selected'), t('Select a team before attaching files.'))

        return false
      }
      if (activeId === HOME_TAB_ID) {
        const title = trimmed || filePaths.map(fileNameFromPath).join(', ')
        // First message: attachments use the deferred upload. The backend
        // session doesn't exist until startChatWith runs agentStart, so that
        // upload is team-scoped (see startChatWith).
        const { messageId, optimisticPart, buildUserMsg, runUpload } = makeAttachmentTurn(
          text,
          filePaths,
          teamId!,
          { turnKind, currentUser, mentions },
        )

        return startChatWith(
          title,
          buildUserMsg(filePaths.length > 0 ? optimisticPart() : null),
          filePaths.length > 0 ? { messageId, run: runUpload } : undefined,
        )
      }
      const tab = tabsRef.current.find((t) => t.id === activeId)

      if (!tab || tab.readOnly) return false
      // Steering carries plain text. Keep typed recipients on the message transport.
      const route = routeSend(
        tab.runtimeState,
        turnKind,
        questionId,
        tab.workspace?.projectId && mentions?.length ? 'queue' : mode,
      )

      // A refused steer falls back to the same server queue as an explicit queued send.
      if (route.steer) {
        // A steer belongs to the session it steers. With none registered yet
        // sendSteering would drop it in silence, so refuse it instead.
        if (!tab.sessionId) {
          toast.error(
            t("The runtime isn't ready yet"),
            t('Your message was not sent. Send it again.'),
          )

          return false
        }
        void sendSteering(activeId, trimmed, filePaths)

        return true
      }
      if (!runtimeAllows(tab.runtimeState, 'reply') && !runtimeMayAcceptLater(tab.runtimeState)) {
        toast.error(runtimeStateLabel(tab.runtimeState))

        return false
      }
      if (uploadingTabsRef.current.has(activeId)) {
        toast.error(t('Attachment upload is still in progress'))

        return false
      }
      // Past the checks above, dispatchTurn renders the message or queues it
      // before anything it awaits; a later failure shows in the conversation.
      void dispatchTurn(activeId, trimmed, filePaths, turnKind, route.decisionReplyTo, mentions)

      return true
    },
    [activeId, startChatWith, dispatchTurn, sendSteering, teamId, currentUser],
  )

  const { steerQueued, removeQueued } = useQueueActions({ tabsRef, setTabs, teamId, sendSteering })

  return { startChatWith, dispatchTurn, sendInActive, steerQueued, removeQueued }
}
