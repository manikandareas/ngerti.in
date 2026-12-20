import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { api } from '../../api'
import { useConversationSidebarMeta } from '../../app/workspace/ConversationSidebarContext'
import { usePaneId, useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { t } from '../../i18n'
import { botIsOnboarding } from '../../lib/agentInputRequests'
import { runtimeStateOf, subscribeRuntimeStates } from '../../lib/agentRuntimeStates'
import { useChatSummaryOpen } from '../../lib/chatSummaryPanel'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { forgetSessionDesktops, publishSessionDesktops } from '../../lib/sessionDesktops'
import { usesWorkspaceClient } from '../../workspace-client'
import { makeAttachmentTurn } from '../agent/panel/attachments'
import { sessionDesktopsOf } from '../agent/panel/shells'
import { useConversationRead } from '../agent/panel/useConversationRead'
import { useAgentSessions } from '../sidebar/agentSessions'
import { toast } from '../ui/toast'
import { botOfChannel, ownsBot } from './botChannel'
import { useProactiveSettings } from '../../api/proactive'
import { sendingPost, stillSending } from './sendingPosts'
import { useLinkedWork } from './useLinkedWork'
import { useBotChatQuestions } from './useBotChatQuestions'
import { useBotComposerControls } from './useBotComposerControls'
import { useBotTaskAccess } from './useBotTaskAccess'
import { useChannel } from './useChannel'
import { useStickToBottom } from './useStickToBottom'
import type { ChannelFixes } from './ChannelReplyFix'
import type { AgentMessageReply, AgentPersistedMessage } from '../../api'
import type { UserInfo } from '../../types'
import type { ComposerSend } from '../agent/panel/composerMentionChips'
import type { AgentPromptSeed } from '../agent/panel/model'
import type { ReactNode } from 'react'

const EMPTY_MESSAGES: AgentPersistedMessage[] = []

export function useChannelPane({
  teamId,
  channelId,
  user,
  visible = true,
  grip,
  titlebarLeading,
  titlebarClassName,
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
  onOpenSession: (sessionId: string) => void
  onOpenTask?: (sessionId: string) => void
  onOpenNgertiinLink?: (href: string, beside?: boolean) => boolean
  /** What the workspace lends to repair an agent that could not reply. */
  fixes?: ChannelFixes
}) {
  const { detail, chat, agents, refresh } = useChannel(teamId, channelId, visible)
  const summaryOpen = useChatSummaryOpen(usePaneId())
  const pane = useWorkspacePane()
  const sidebar = useConversationSidebarMeta()
  const groupSummary = usesWorkspaceClient && chat?.group === true

  useConversationRead(channelId, visible)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [restore, setRestore] = useState<AgentPromptSeed | null>(null)
  const unsent = useRef<{ key: string; id: string } | null>(null)
  const [sending, setSending] = useState<AgentPersistedMessage[]>([])
  const [replying, setReplying] = useState<AgentMessageReply | null>(null)
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dropRef = useRef<((dt: DataTransfer) => void) | null>(null)
  const title = chat ? chat.title || t('New Group Chat') : ''
  const bot = botOfChannel(chat)
  const botState = useSyncExternalStore(subscribeRuntimeStates, () => runtimeStateOf(bot))
  const preparingFirstReply = runtimeTurnActive(botState)
  const firstReplyFailed =
    detail?.timelineEvents?.some((event) => event.kind === 'agent_reply_failed') ?? false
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
  const canOpenTask = taskAccess && !settingUp

  useEffect(() => {
    if (!bot) return
    publishSessionDesktops(bot, {
      ...sessionDesktopsOf(teamId, { runtimeState: botState, foreign: !botOwned }),
      dock: channelId,
    })

    return () => forgetSessionDesktops(bot, channelId)
  }, [bot, teamId, botState, botOwned, channelId])
  const stored = detail?.messages ?? EMPTY_MESSAGES
  const pending = stillSending(stored, sending)

  if (pending !== sending) setSending(pending)
  const messages = useMemo(
    () => (pending.length === 0 ? stored : [...stored, ...pending]),
    [stored, pending],
  )
  const stickToBottom = useStickToBottom(
    scrollRef,
    composer,
    JSON.stringify([user.id, teamId, channelId]),
    detail !== null,
  )
  const linked = useLinkedWork(teamId, channelId, !!detail && visible, onOpenSession)
  const questions = useBotChatQuestions(
    teamId,
    bot,
    botOwned,
    onOpenSession,
    !messages.length,
    !bot && detail && !detail.readOnly ? channelId : undefined,
    needsRuntime,
    linked.answerable,
    channelId,
  )

  function draftRoutine() {
    const text = t('Help me set up a routine. Ask me what to do and when to run it.')
    const editor = composer?.querySelector<HTMLElement>('[contenteditable="true"]')

    if (editor?.textContent?.includes(text)) {
      editor.focus()

      return
    }
    setRestore({ text, nonce: Date.now(), mode: 'text' })
  }

  const send: ComposerSend = (text, filePaths, mentions, options) => {
    void postDraft(text, filePaths, mentions, options)

    return true
  }

  const focusComposer = useCallback(() => {
    requestAnimationFrame(() =>
      composer?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus(),
    )
  }, [composer])

  async function postDraft(...[text, paths, mentions, options]: Parameters<ComposerSend>) {
    if (!text.trim() && paths.length === 0) return
    const reply = replying ?? undefined
    const key = [reply?.id, text, ...paths].join('\n')
    const id = unsent.current?.key === key ? unsent.current.id : crypto.randomUUID()
    const files = paths.length
      ? makeAttachmentTurn(text, paths, teamId, { previews: options?.imageThumbs })
      : null

    unsent.current = { key, id }
    stickToBottom()
    setReplying(null)
    setSending((posts) => [
      ...posts,
      sendingPost(id, text, user, files?.optimisticPart(), mentions, reply),
    ])
    try {
      const upload = files ? (await files.runUpload()).groupId : undefined

      await api.agentPostChannelMessage(
        channelId,
        teamId,
        text,
        id,
        upload,
        mentions?.map((mention) => mention.id),
        reply?.id,
      )
    } catch (error) {
      setSending((posts) => posts.filter((post) => post.id !== id))
      toast.apiError(t('Could not send the message'), error)
      setRestore({ text, filePaths: paths, nonce: Date.now() })
      setReplying(reply ?? null)

      return
    }
    unsent.current = null
    refresh()
  }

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
    historyOpen,
    setHistoryOpen,
    restore,
    setRestore,
    replying,
    setReplying,
    setComposer,
    scrollRef,
    dropRef,
    title,
    bot,
    botState,
    preparingFirstReply,
    firstReplyFailed,
    botOwned,
    controls,
    chief,
    needsRuntime,
    canOpenTask,
    messages,
    linked,
    questions,
    send,
    focusComposer,
    draftRoutine:
      bot && botOwned && detail && !detail.readOnly && !needsRuntime ? draftRoutine : undefined,
  }
}

export type ChannelPaneModel = ReturnType<typeof useChannelPane>
