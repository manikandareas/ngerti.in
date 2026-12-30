import { useCallback, useEffect, useRef, useState } from 'react'

import { setWorkMode } from '../../app/workspace/code/workMode'
import { listenForBotFocus } from '../../app/workspace/messageBot'
import { useConversationSidebarMeta } from '../../app/workspace/ConversationSidebarContext'
import { usePaneId, useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { t } from '../../i18n'
import { useChatSummaryOpen } from '../../lib/chatSummaryPanel'
import { usesWorkspaceClient } from '../../workspace-client'
import { request, withQuery } from '../../workspace-request'
import { useConversationRead } from '../agent/panel/useConversationRead'

import { groupTitle } from './newGroup'
import { useBotChatQuestions } from './useBotChatQuestions'
import { useChannel } from './useChannel'
import { useChannelBot } from './useChannelBot'
import { useChannelSend } from './useChannelSend'
import { useLinkedWork } from './useLinkedWork'
import { useSendingPosts } from './useSendingPosts'
import { useStickToBottom } from './useStickToBottom'

import type { Work } from './linkedWorkModel'
import type { ChannelFixes } from './ChannelReplyFix'
import type { AgentConversation, AgentConversationDetail, AgentMessageReply } from '../../api'
import type { AgentPromptSeed as WorkspaceBotPrompt } from '../../app/workspaceTabState'
import type { UserInfo } from '../../types'
import type { AgentPromptSeed } from '../agent/panel/model'
import type { ReactNode } from 'react'

const EDITOR = '[contenteditable="true"]'

const chatTitle = (chat?: AgentConversation) =>
  chat?.group ? groupTitle(chat.title) : chat ? chat.title || t('New Group Chat') : ''

/** Only the web client draws a group's summary. */
const hasGroupSummary = (webClient: boolean, chat?: AgentConversation) =>
  webClient && chat?.group === true

const hasFailedReply = (detail: AgentConversationDetail | null) =>
  detail?.timelineEvents?.some((event) => event.kind === 'agent_reply_failed') ?? false

export function useChannelPane({
  teamId,
  channelId,
  user,
  visible = true,
  grip,
  titlebarLeading,
  titlebarClassName,
  botPrompt,
  consumeBotPrompt,
  draftSurfaceId,
  onOpenSession,
  onOpenTask,
  onOpenNgertiinLink,
  fixes,
}: {
  teamId: string
  channelId: string
  user: UserInfo
  visible?: boolean
  grip?: ReactNode
  titlebarLeading?: ReactNode
  titlebarClassName?: string
  botPrompt?: WorkspaceBotPrompt
  consumeBotPrompt?: () => void
  draftSurfaceId?: string
  onOpenSession: (sessionId: string) => void
  onOpenTask?: (sessionId: string, placement?: 'side') => void
  onOpenNgertiinLink?: (href: string, beside?: boolean) => boolean
  /** What the workspace lends to repair an agent that could not reply. */
  fixes?: ChannelFixes
}) {
  const channel = useChannel(teamId, channelId, visible)
  const { detail, chat, agents, refresh } = channel
  const paneId = usePaneId()
  const summaryOpen = useChatSummaryOpen(paneId)
  const pane = useWorkspacePane()
  const sidebar = useConversationSidebarMeta()
  const groupSummary = hasGroupSummary(usesWorkspaceClient, chat)

  useConversationRead(channelId, visible)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [restore, setRestore] = useState<AgentPromptSeed | null>(null)
  const [workReply, setWorkReply] = useState<Work | null>(null)
  const [replying, setReplying] = useState<AgentMessageReply | null>(null)
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dropRef = useRef<((dt: DataTransfer) => void) | null>(null)
  const title = chatTitle(chat)
  const channelBot = useChannelBot({ teamId, channelId, user, channel, fixes })
  const { bot, botOwned, chief, needsRuntime } = channelBot
  const { messages, setSending, pendingPost } = useSendingPosts(
    detail?.messages,
    detail?.pendingPosts,
    Boolean(bot) && !channelBot.preparingFirstReply,
  )
  const stickToBottom = useStickToBottom(
    scrollRef,
    composer,
    JSON.stringify([user.id, teamId, channelId]),
    detail !== null,
  )
  const writable = detail !== null && !detail.readOnly

  const eligibleDM = bot && !chat?.archivedAt && visible && writable && !needsRuntime

  const prepare = Boolean(eligibleDM && botOwned && usesWorkspaceClient)

  useEffect(() => {
    if (!prepare) return
    const path = `/agent/conversations/${encodeURIComponent(channelId)}/channel-prepare`

    // A cold connection can still be opened normally when the user sends.
    void request(withQuery(path, { teamId }), 'POST').catch(() => null)
  }, [prepare, teamId, channelId, bot])

  useEffect(() => {
    if (!eligibleDM || !composer) return
    // A deep link or a split can display the DM before its sidebar has loaded.
    setWorkMode(teamId, paneId, { lastBotChat: channelId })

    return listenForBotFocus(teamId, paneId, () => composer.querySelector<HTMLElement>(EDITOR))
  }, [eligibleDM, channelId, teamId, paneId, composer])
  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => composer?.querySelector<HTMLElement>(EDITOR)?.focus())
  }, [composer])
  const replyToWork = (row: Work) => {
    setReplying(null)
    setWorkReply(row)
    focusComposer()
  }
  const linked = useLinkedWork(
    teamId,
    channelId,
    detail !== null && visible,
    onOpenTask ?? onOpenSession,
    writable ? replyToWork : undefined,
    agents,
  )
  const questions = useBotChatQuestions(
    teamId,
    bot,
    botOwned,
    onOpenSession,
    !messages.length,
    !bot && writable ? channelId : undefined,
    needsRuntime,
    linked.answerable,
    channelId,
  )

  function draftRoutine() {
    const text = t('Help me set up a routine. Ask me what to do and when to run it.')
    const editor = composer?.querySelector<HTMLElement>(EDITOR)

    if (editor?.textContent.includes(text)) {
      editor.focus()

      return
    }
    setRestore({ text, nonce: Date.now(), mode: 'text' })
  }

  const send = useChannelSend({
    teamId,
    channelId,
    user,
    replying,
    workReply,
    setWorkReply,
    managedSelectionId: needsRuntime ? chief?.managedOffer?.selectionId : undefined,
    setReplying,
    setSending,
    setRestore,
    stickToBottom,
    refresh,
  })

  return {
    teamId,
    channelId,
    user,
    visible,
    grip,
    titlebarLeading,
    titlebarClassName,
    onOpenSession,
    onOpenTask,
    onOpenNgertiinLink,
    fixes,
    detail,
    chat,
    agents,
    refresh,
    summaryOpen,
    pane,
    sidebar,
    groupSummary,
    draftSurfaceId: draftSurfaceId ?? paneId,
    botPrompt: botPrompt?.botTeamId === teamId ? botPrompt : undefined,
    consumeBotPrompt,
    historyOpen,
    setHistoryOpen,
    restore,
    setRestore,
    replying,
    setReplying,
    workReply,
    setWorkReply,
    setComposer,
    scrollRef,
    dropRef,
    title,
    ...channelBot,
    firstReplyFailed: hasFailedReply(detail),
    messages,
    pendingPost,
    linked,
    questions,
    send,
    focusComposer,
    draftRoutine: bot && botOwned && writable && !needsRuntime ? draftRoutine : undefined,
  }
}

export type ChannelPaneModel = ReturnType<typeof useChannelPane>
