import { t } from '../../../i18n/index.ts'
import { toast } from '../../ui/toast.ts'
import { keepFailedUpload } from './codeUploadRetries.ts'
import type { Message } from './model'
import type { AgentMessageMention } from '../../../api/agent-types'

import type { DispatchTurnCtx } from './turnDispatchContext.ts'

export function recordTurnUploadFailure(
  ctx: DispatchTurnCtx,
  err: unknown,
  retryKey: string | undefined,
  tabId: string,
  draft: {
    messageId: string
    text: string
    filePaths: string[]
    turnKind?: Message['turnKind']
    mentions?: AgentMessageMention[]
  },
) {
  const { setTabs, tabsRef, syncTranscriptNow, uploadingTabsRef } = ctx
  const { messageId, text, filePaths, turnKind, mentions } = draft
  uploadingTabsRef.current.delete(tabId)
  if (retryKey) {
    // Nothing was sent. Exclude even the text from future turns and offer a local retry.
    setTabs((prev) =>
      prev.map((item) =>
        item.id === tabId
          ? { ...item, messages: item.messages.filter((m) => m.id !== messageId) }
          : item,
      ),
    )
    keepFailedUpload(retryKey, {
      id: messageId,
      toastId: toast.apiError(t('Upload failed'), err),
      text,
      filePaths,
      turnKind,
      mentions,
      questionId: ctx.decisionReplyTo,
      mode: 'queue',
    })

    return
  }
  // Patch the card to error against the latest tab state, then persist so
  // a reopened conversation doesn't show a stale uploading card.
  const current = tabsRef.current.find((t) => t.id === tabId)
  const patchedMessages = (current?.messages ?? []).map((m) =>
    m.id === messageId
      ? {
          ...m,
          parts: m.parts.map((p) =>
            p.type === 'transfer-upload'
              ? {
                  ...p,
                  status: 'error' as const,
                  files: p.files.map((f) => ({ ...f, status: 'failed' })),
                }
              : p,
          ),
        }
      : m,
  )

  setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, messages: patchedMessages } : t)))
  if (current) syncTranscriptNow({ ...current, messages: patchedMessages })
  toast.apiError(t('Upload failed'), err)
}
