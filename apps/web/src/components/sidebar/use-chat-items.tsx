import { useEffect, useMemo, useRef, useState } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { useMinuteClock } from '../../hooks/useMinuteClock'
import { t } from '../../i18n'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { useAgentActivityTimes, useAgentUnreadSessions } from '../../lib/agentUnreadSessions'
import { runtimeTurnActive, runtimeBackgroundRunning } from '../../lib/runtimeExecution'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { botOfChannel } from '../channels/botChannel'
import { toast } from '../ui/toast'

import { botChatRows } from './bot-status'
import { chatSidebarItem } from './chat-item'
import { nextReplyInbox } from './replyInbox'
import { RowMenuButton } from './row-menu-button'

import type { Item } from './types'
import type { AgentConversation } from '../../api'

// Offer notifications once when work continues outside the foreground.
// Only the user's explicit action can trigger the system prompt.
async function offerNotifications() {
  const native = workspaceDesktopBridge()?.notificationPermission
  const key = 'ngertiin.backgroundNotificationOffer'

  if (!native || readLocalStorage(key)) return
  try {
    if ((await native(false)) !== 'default' || readLocalStorage(key)) return
    writeLocalStorage(key, 'shown')
    toast.info(
      t('Work is continuing in the background.'),
      t('Get notified when your Bot finishes.'),
      {
        action: {
          label: t('Allow notifications'),
          onClick: () => {
            void native(true)
              .then((result) => {
                if (result === 'denied') toast.info(t('Notification permission was denied.'))
              })
              .catch(() => toast.info(t('System notifications are not available in this client.')))
          },
        },
      },
    )
  } catch {
    // The manual notification control remains available in Privacy.
  }
}

/**
 * The sidebar's chat rows: one per conversation, and under each Bot's chat its
 * sub-agents, with what they are doing.
 */
export function useChatItems({
  agentSessions,
  teamId,
  chatShown,
  agentSessionId,
}: {
  agentSessions: AgentConversation[]
  teamId: string
  chatShown: boolean
  agentSessionId: string | null
}): Item[] {
  const runtimeStates = useAgentRuntimeStates()
  const unreadSessions = useAgentUnreadSessions()
  const activityTimes = useAgentActivityTimes()
  const avatarPicks = useAgentAvatarPicks()
  const openId = chatShown ? (agentSessionId ?? undefined) : undefined
  const previousOpen = useRef(openId)
  const previousUnread = useRef(unreadSessions)
  const previousWorking = useRef<ReadonlySet<string>>(new Set())
  const [pendingReplies, setPendingReplies] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    const working = new Set(
      agentSessions
        .filter((conversation) => {
          const state = runtimeStates.get(conversation.sessionId) ?? conversation.runtimeState

          return (
            runtimeTurnActive(state) ||
            runtimeBackgroundRunning(state) ||
            Boolean(conversation.activeRun)
          )
        })
        .map((conversation) => conversation.sessionId),
    )
    const previous = previousOpen.current

    previousOpen.current = openId
    if (
      previous &&
      previousWorking.current.has(previous) &&
      working.has(previous) &&
      previous !== openId
    )
      void offerNotifications()
    const beforeUnread = previousUnread.current

    previousUnread.current = unreadSessions
    const before = previousWorking.current

    previousWorking.current = working
    setPendingReplies((pending) => {
      const next = nextReplyInbox(pending, before, working, openId, beforeUnread)

      return next.size === pending.size && [...next].every((id) => pending.has(id)) ? pending : next
    })
  }, [agentSessions, runtimeStates, openId, unreadSessions])
  const background =
    openId &&
    runtimeBackgroundRunning(
      runtimeStates.get(openId) ??
        agentSessions.find((item) => item.sessionId === openId)?.runtimeState,
    )

  useEffect(() => {
    if (background) void offerNotifications()
  }, [background])
  // A listing poll or a pane redraw can leave every chat unchanged. Reuse the
  // rows and their status nodes until the inputs or time labels can change.
  const minute = Math.floor(useMinuteClock().getTime() / 60_000)

  return useMemo(() => {
    const byId = new Map(
      agentSessions.map((conversation) => [conversation.sessionId, conversation]),
    )
    const kidsOf = new Map<string, AgentConversation[]>()

    // A Bot is never listed as a sub-agent under another Bot's chat; it has a row of its own.
    for (const conversation of agentSessions)
      if (
        conversation.parentSessionId &&
        !isBotRow(conversation, avatarPicks.get(conversation.sessionId))
      )
        kidsOf.set(conversation.parentSessionId, [
          ...(kidsOf.get(conversation.parentSessionId) ?? []),
          conversation,
        ])
    const run = (conversation: AgentConversation) => ({
      conversation,
      runtimeState: runtimeStates.get(conversation.sessionId),
    })

    return agentSessions.flatMap((conversation) => {
      const unread = unreadSessions.has(conversation.sessionId)
      const item = chatSidebarItem({
        conversation: {
          ...conversation,
          lastActiveAt: activityTimes.get(conversation.sessionId) ?? conversation.lastActiveAt,
        },
        teamId,
        active: openId === conversation.sessionId,
        runtimeState: runtimeStates.get(conversation.sessionId),
        unread,
        picked: avatarPicks.get(conversation.sessionId),
      })
      // A menu rather than a one-click archive: a stray click only opens it.
      const row = {
        ...item,
        ...(pendingReplies.has(conversation.sessionId) && {
          taskState: 'attention' as const,
          finished: false,
        }),
        actions: <RowMenuButton title={item.label} />,
      }
      // A Bot's chat, or a Bot with no chat yet in its own row: both show the Bot's work alike.
      const botId =
        conversation.kind === 'channel'
          ? botOfChannel(conversation)
          : item.bot
            ? conversation.sessionId
            : undefined

      if (!botId) return [row]
      const bot = byId.get(botId)

      const rows = botChatRows({
        openId,
        faces: conversation.faces,
        chat: row,
        bot: bot && run(bot),
        kids: (kidsOf.get(botId) ?? []).map(run),
        teamId,
        unread,
      })

      // A Bot's own row already has its sub-agents under it; only a chat gathers copies of them.
      return conversation.kind === 'channel' ? rows : rows.slice(0, 1)
    })
  }, [
    agentSessions,
    teamId,
    openId,
    runtimeStates,
    unreadSessions,
    activityTimes,
    avatarPicks,
    pendingReplies,
    minute,
  ])
}
