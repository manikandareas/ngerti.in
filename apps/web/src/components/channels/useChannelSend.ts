import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { makeAttachmentTurn } from '../agent/panel/attachments'
import { toast } from '../ui/toast'

import { expectChatChange, refreshSentPost } from './agentChanges'
import { sendingPost } from './sendingPosts'

import type { Work } from './linkedWorkModel'
import type { AgentMessageReply, AgentPersistedMessage } from '../../api'
import type { UserInfo } from '../../types'
import type { ComposerSend } from '../agent/panel/composerMentionChips'
import type { AgentPromptSeed } from '../agent/panel/model'
import type { Dispatch, SetStateAction } from 'react'

// Track concurrent posts separately from the one draft the composer can restore.
function createDeliveries() {
  const pending = new Set<string>()
  let restored: { key: string; id: string } | undefined

  return {
    begin(key: string) {
      if (pending.has(key)) return
      const id = restored?.key === key ? restored.id : crypto.randomUUID()

      pending.add(key)
      restored = undefined

      return id
    },
    fail(key: string, id: string) {
      restored = { key, id }
    },
    finish(key: string) {
      pending.delete(key)
    },
  }
}

/** Posts a draft to the chat: shown at once, and put back in the composer if it fails. */
export function useChannelSend({
  teamId,
  channelId,
  user,
  replying,
  workReply,
  setWorkReply,
  managedSelectionId,
  setReplying,
  setSending,
  setRestore,
  stickToBottom,
  refresh,
}: {
  teamId: string
  channelId: string
  user: UserInfo
  replying: AgentMessageReply | null
  workReply?: Work | null
  setWorkReply?: Dispatch<SetStateAction<Work | null>>
  /** The Ngertiin AI offer that a Bot's first message accepts. */
  managedSelectionId?: string
  setReplying: (reply: AgentMessageReply | null) => void
  setSending: Dispatch<SetStateAction<AgentPersistedMessage[]>>
  setRestore: (seed: AgentPromptSeed) => void
  stickToBottom: () => void
  refresh: () => void
}): ComposerSend {
  const client = useQueryClient()
  const [deliveries] = useState(createDeliveries)

  async function postDraft(...[text, paths, mentions, options]: Parameters<ComposerSend>) {
    if (!text.trim() && paths.length === 0) return
    const reply = replying ?? undefined
    const key = JSON.stringify([
      teamId,
      channelId,
      managedSelectionId,
      reply?.id,
      workReply?.id,
      text,
      paths,
    ])

    const id = deliveries.begin(key)

    if (!id) return
    try {
      const files = paths.length
        ? makeAttachmentTurn(text, paths, teamId, { previews: options?.imageThumbs })
        : null

      stickToBottom()
      setReplying(null)
      setWorkReply?.(null)
      setSending((posts) => [
        ...posts,
        sendingPost(id, text, user, files?.optimisticPart(), mentions, reply),
      ])
      const upload = files ? (await files.runUpload()).groupId : undefined

      const sentAt = Date.now()
      const receipt = await api.agentPostChannelMessage(
        channelId,
        teamId,
        text,
        id,
        upload,
        mentions?.map((mention) => mention.id),
        reply?.id,
        managedSelectionId,
        workReply?.id,
      )

      expectChatChange(client, teamId, channelId, sentAt)
      if (receipt.operationId) void client.invalidateQueries({ queryKey: ['cloud', teamId] })
      if (managedSelectionId !== undefined) {
        void client.invalidateQueries({ queryKey: queryKeys.proactive(teamId) })
        void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
      }
    } catch (error) {
      // The most recently restored draft owns the retry ID. A different post
      // completing later must not change it.
      deliveries.fail(key, id)
      setSending((posts) => posts.filter((post) => post.id !== id))
      toast.apiError(
        workReply
          ? t('Could not send this Task reply. Check the reference and try again.')
          : t('Could not send the message'),
        error,
      )
      setRestore({ text, filePaths: paths, nonce: Date.now() })
      setReplying(replying)
      if (workReply) setWorkReply?.((current) => current ?? workReply)

      return
    } finally {
      deliveries.finish(key)
    }
    void refreshSentPost(client, teamId, channelId, id, refresh)
  }

  return (...draft) => {
    if (workReply && !draft[0].trim()) {
      toast.error(t('Write a message for this Task.'))

      return false
    }
    void postDraft(...draft)

    return true
  }
}
