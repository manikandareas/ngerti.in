import { useAgentSessions } from '../../components/sidebar/agentSessions.ts'
import { t } from '../../i18n'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices.ts'
import { usePrivateAccess } from '../website/access'

import { botAbove, inboxQuestions } from './inboxItems.ts'
import { useAnsweredOnDevice, useInboxListing } from './useInbox.ts'

import type { InboxQuestion } from './inboxItems.ts'

/**
 * The Inbox's rows, as the sidebar's list and the Inbox page both show them; null while loading.
 * With `snoozed`, the questions set aside instead, which the sidebar lists below them.
 */
export function useInboxQuestions(
  teamId: string,
  reloadKey?: unknown,
  snoozed = false,
): InboxQuestion[] | null {
  const listing = useInboxListing(teamId, reloadKey).data
  const onDevice = useAnsweredOnDevice()
  // The sidebar's chats hold the parents a waiting task hangs under, up to its Bot.
  const chats = useAgentSessions(teamId).data ?? []
  const picks = useAgentAvatarPicks()

  const access = usePrivateAccess(teamId)

  if (!listing && !access?.requests.length) return null
  const byId = new Map([...chats, ...(listing ?? [])].map((row) => [row.sessionId, row]))

  const privateQuestions: InboxQuestion[] = (access?.requests ?? []).map((row) => ({
    website: row,
    conversation: byId.get(row.sessionId) ?? {
      sessionId: row.sessionId,
      teamId,
      title: row.work || row.bot,
      isOwner: true,
      firstMessage: '',
      messageCount: 0,
      createdAt: row.createdAt,
      lastActiveAt: row.createdAt,
    },
    request: {
      id: row.id,
      category: 'website_sign_in',
      status: 'open',
      askedAt: row.createdAt,
      question: t('Website sign-in'),
      body: row.bot,
    },
  }))

  return inboxQuestions(
    listing ?? [],
    onDevice,
    (conversation) =>
      botAbove(conversation, byId, (row) => isBotRow(row, picks.get(row.sessionId))),
    { snoozed, privateQuestions },
  )
}
