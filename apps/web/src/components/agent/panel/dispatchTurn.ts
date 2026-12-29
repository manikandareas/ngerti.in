import { getActiveDiagramId } from '../../../architecture/activeDiagram.ts'
import { t } from '../../../i18n/index.ts'
import { track, trackError } from '../../../lib/analytics.ts'
import { managedOffer } from '../../../lib/managedOffer.ts'
import { answeringInbox } from '../../../views/inbox/useInbox.ts'
import { toast } from '../../ui/toast.ts'

import { makeAttachmentTurn } from './attachments.ts'
import { supersedePendingApprovals, finalizeIncompleteTools } from './clientTools.ts'
import { uploadScope } from './codeUploadRetries.ts'
import {
  rememberDispatchedDraft,
  rememberSideSend,
  showQueued,
  withoutQueued,
} from './queuedAutoSend.ts'
import { INTERRUPTED_TOOL_MESSAGE, newAgentStreamId } from './stall.ts'
import { getAgentLocale } from './textUtils.ts'
import { toPersistedMessages, toUiMessages } from './toUiMessages.ts'
import { forkImport, trackForkImport } from './turnDispatchContext.ts'
import { recordTurnUploadFailure } from './turnUploadFailure.ts'

import type { Message } from './model'
import type { TransferUploadPart } from './parts'
import type { DispatchTurnCtx } from './turnDispatchContext.ts'
import type { AgentMessageMention } from '../../../api/agent-types'

export async function runDispatchTurn(
  ctx: DispatchTurnCtx,
  tabId: string,
  text: string,
  filePaths: string[],
  turnKind?: Message['turnKind'],
  mentions?: AgentMessageMention[],
  retryWorkspaceMessageId?: string,
) {
  const {
    currentUser,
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
  } = ctx

  const trimmed = text.trim()

  if (!trimmed && filePaths.length === 0 && !retryWorkspaceMessageId) return
  // Every attachment, images included, goes via the transfer store; the runtime gets local files.
  if (filePaths.length > 0 && !teamId) {
    toast.error(t('No team selected'), t('Select a team before attaching files.'))

    return
  }
  const tab = tabsRef.current.find((t) => t.id === tabId)

  if (!tab) return
  if (tab.readOnly) return
  const retry =
    retryWorkspaceMessageId &&
    ['preparing', 'failed', 'cancelled'].includes(tab.workspace?.state ?? '') &&
    !tab.streaming &&
    !tab.foreign &&
    tab.messages.length === 1 &&
    tab.messages[0]?.role === 'user' &&
    tab.messages[0].id === retryWorkspaceMessageId
      ? tab.messages[0]
      : undefined

  if (retryWorkspaceMessageId && (!retry || filePaths.length)) return
  stoppedRunIdsRef.current.delete(tab.sessionId)
  // Read before an upload: the send must carry the terms that were on screen.
  const offer = tab.workspace?.projectId
    ? undefined
    : managedOffer(teamId, tab.providerConnectionId)

  const attachmentTurn = retry
    ? undefined
    : makeAttachmentTurn(text, filePaths, teamId!, { turnKind, currentUser, mentions })
  const messageId = retry?.id ?? attachmentTurn!.messageId
  const baseMessages =
    tab.runtimeState?.schemaVersion === 2
      ? tab.messages
      : supersedePendingApprovals(finalizeIncompleteTools(tab.messages, INTERRUPTED_TOOL_MESSAGE))

  let uploadPart: TransferUploadPart | null = null

  if (filePaths.length > 0 && attachmentTurn) {
    const { buildUserMsg, optimisticPart, runUpload } = attachmentTurn

    const retryKey = tab.workspace?.projectId ? uploadScope(teamId, tab) : undefined

    // Mark the tab busy so a second send queues instead of racing the upload.
    uploadingTabsRef.current.add(tabId)
    // Surface the message + loading card before the (potentially slow) upload.
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId ? { ...t, messages: [...baseMessages, buildUserMsg(optimisticPart())] } : t,
      ),
    )
    try {
      uploadPart = await runUpload()
    } catch (err) {
      recordTurnUploadFailure(ctx, err, retryKey, tabId, {
        messageId,
        text,
        filePaths,
        turnKind,
        mentions,
      })

      return
    }
    uploadingTabsRef.current.delete(tabId)
  }

  track('agent_message_sent', {
    message_length: trimmed.length,
    file_count: filePaths.length,
    has_files: filePaths.length > 0,
    turn_index: tab.messages.length,
  })
  const userMsg = retry ?? attachmentTurn!.buildUserMsg(uploadPart)
  const streamId = newAgentStreamId()
  const streamStartedAt = Date.now()

  rememberDispatchedDraft(streamId, { id: messageId, text, filePaths, turnKind })
  // Patch the optimistic message by id against the latest tab state (it was
  // already rendered for uploads); append for the no-attachment case.
  const current = tabsRef.current.find((t) => t.id === tabId) ?? tab
  const nextMessages = current.messages.some((m) => m.id === messageId)
    ? current.messages.map((m) => (m.id === messageId ? userMsg : m))
    : [...baseMessages, userMsg]
  const credentialAccess = sendableCredentialAccess(
    credentialAccessRef.current.get(tab.sessionId) ?? tab.credentialAccess,
  )

  // The Inbox badge drops the question this answers at once; a failed send shows it again.
  const startTurn = (messages: Message[]) =>
    answeringInbox(
      ctx.decisionReplyTo,
      window.api.agentStart({
        ...(tab.workspace?.projectId &&
        tab.queueControl?.held &&
        tab.queueControl.canResume &&
        tab.queueControl.reason === 'stop' &&
        !ctx.decisionReplyTo
          ? { resumeQueueRevision: tab.queueControl.revision }
          : {}),
        decisionReplyTo: ctx.decisionReplyTo,
        streamId,
        sessionId: tab.sessionId,
        agentRuntime: tab.agentRuntime,
        runtimeId: tab.runtimeId,
        ...(offer && { managedOffer: offer }),
        teamId,
        messages: toUiMessages(messages),
        baseIndex: tab.historyBaseIndex,
        locale: getAgentLocale(),
        url: urlRef.current,
        kubeContext: kubeContextRef.current ?? undefined,
        diagramId: getActiveDiagramId() ?? undefined,
        credentialAccess,
      }),
    )

  // Import a fork's copied history before sending its first new message.
  // Syncing that message first would prevent /chat from attributing it.
  const forkHistory = tab.unsaved && baseMessages.some((m) => m.role === 'user')

  // The tab shows a running turn: send at once without taking its stream. The
  // server queues the message behind that turn, or starts it if it just ended.
  // A fork's first turn may still be importing: start after that turn, never import.
  if (current.streaming && current.streamId) {
    rememberSideSend(streamId, tabId)
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId
          ? showQueued(
              { ...t, messages: t.messages.filter((m) => m.id !== messageId) },
              { id: messageId, text, filePaths, turnKind },
            )
          : t,
      ),
    )
    // Counting the live reply before it is stored forces a 409 and a second send.
    const prefix = current.messages.filter(
      (m) => m.id !== messageId && !(m.role === 'assistant' && m.id === current.streamId),
    )

    void (forkImport(tabId) ?? Promise.resolve())
      .then(() => startTurn([...prefix, userMsg]))
      .catch((err: unknown) => {
        setTabs((prev) => prev.map((t) => (t.id === tabId ? withoutQueued(t, messageId) : t)))
        toast.apiError(t('Could not send your message'), err)
      })

    return
  }

  setTabs((prev) =>
    prev.map((t) =>
      t.id === tabId
        ? {
            ...t,
            messages: nextMessages,
            streaming: true,
            connected: false,
            phase: null,
            streamId,
            streamStartedAt,
            error: null,
            agentSetupRequired: null,
            bootQuiet: false,
            autoResumeAttempts: 0,
            credentialAccess,
            promptSuggestion: null,
            // The first turn stores the session, so a fork is no longer unsaved;
            // one with copied turns stays unsaved until their import lands.
            unsaved: forkHistory ? t.unsaved : false,
          }
        : t,
    ),
  )
  if (!forkHistory) {
    syncTranscriptNow({
      ...tab,
      messages: nextMessages,
      streaming: true,
      connected: false,
      phase: null,
      streamId,
      streamStartedAt,
      error: null,
      agentSetupRequired: null,
      autoResumeAttempts: 0,
      credentialAccess,
    })
  }
  const importForkHistory = forkHistory
    ? window.api.agentSyncConversationTranscript({
        sessionId: tab.sessionId,
        agentRuntime: tab.agentRuntime,
        runtimeId: tab.runtimeId,
        teamId,
        title: tab.title,
        messages: toPersistedMessages(baseMessages),
        import: true,
      })
    : Promise.resolve()

  if (forkHistory) trackForkImport(tabId, importForkHistory)
  void importForkHistory
    .then(() => {
      if (forkHistory) {
        setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, unsaved: false } : t)))
      }

      return startTurn(nextMessages)
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err)

      trackError(
        {
          source: 'agent_stream',
          phase: 'agent_start_failed',
          message,
          streamId,
          sessionId: tab.sessionId,
        },
        err,
      )
      // The Inbox shows no transcript: the question it put back needs a reason.
      if (ctx.decisionReplyTo) toast.apiError(t('Could not send your answer'), err)
      setTabs((prev) =>
        prev.map((t) =>
          t.streamId === streamId
            ? {
                ...t,
                streaming: false,
                streamId: null,
                phase: null,
                streamStartedAt: null,
                error: message,
              }
            : t,
        ),
      )
    })
}

export { forkImport } from './turnDispatchContext.ts'
export type { DispatchTurnCtx } from './turnDispatchContext.ts'
