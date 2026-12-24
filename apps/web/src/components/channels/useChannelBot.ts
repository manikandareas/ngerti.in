import { useEffect, useSyncExternalStore } from 'react'

import { useProactiveSettings } from '../../api/proactive'
import { botIsOnboarding } from '../../lib/agentInputRequests'
import { runtimeStateOf, subscribeRuntimeStates } from '../../lib/agentRuntimeStates'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { forgetSessionDesktops, publishSessionDesktops } from '../../lib/sessionDesktops'
import { sessionDesktopsOf } from '../agent/panel/shells'
import { useAgentSessions } from '../sidebar/agentSessions'

import { botOfChannel, ownsBot } from './botChannel'
import { useBotComposerControls } from './useBotComposerControls'
import { useBotTaskAccess } from './useBotTaskAccess'

import type { ChannelFixes } from './ChannelReplyFix'
import type { useChannel } from './useChannel'
import type { UserInfo } from '../../types'

/** The Bot a 1:1 chat is with: whose it is, what it is doing, and what its composer offers. */
export function useChannelBot({
  teamId,
  channelId,
  user,
  channel: { chat, detail, agents, refresh },
  fixes,
}: {
  teamId: string
  channelId: string
  user: UserInfo
  channel: ReturnType<typeof useChannel>
  fixes?: ChannelFixes
}) {
  const bot = botOfChannel(chat)
  const botState = useSyncExternalStore(subscribeRuntimeStates, () => runtimeStateOf(bot))
  const botOwned = ownsBot(teamId, bot, user.id, detail && agents)
  const lent = { manage: fixes?.onOpenAgentSettings, agents }
  const sessions = useAgentSessions(teamId).data
  const { data: chief } = useProactiveSettings(botOwned ? teamId : '')
  const needsRuntime = chief?.dmChannelId === channelId && chief.status === 'setup'
  // Load the Bot's binding after Start chat has saved the selected account.
  const composerBot = needsRuntime ? undefined : bot
  const controls = useBotComposerControls(
    teamId,
    composerBot,
    botOwned,
    user,
    botState,
    refresh,
    lent,
  )
  const settingUp = sessions?.some((row) => row.sessionId === bot && botIsOnboarding(row))
  const taskAccess = useBotTaskAccess(teamId, bot, botOwned)

  useEffect(() => {
    if (!bot) return
    publishSessionDesktops(bot, {
      ...sessionDesktopsOf(teamId, { runtimeState: botState, foreign: !botOwned }),
      dock: channelId,
    })

    return () => forgetSessionDesktops(bot, channelId)
  }, [bot, teamId, botState, botOwned, channelId])

  return {
    bot,
    botState,
    preparingFirstReply: runtimeTurnActive(botState),
    botOwned,
    chief,
    needsRuntime,
    controls,
    canOpenTask: taskAccess && !settingUp,
  }
}
