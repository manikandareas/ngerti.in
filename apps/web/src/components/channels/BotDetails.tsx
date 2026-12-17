import { ListTodo } from 'lucide-react'
import { useRef } from 'react'

import { useConversationSidebar } from '../../app/workspace/ConversationSidebarContext'
import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { t } from '../../i18n'
import { dismissBotDetails, setBotDetailsOpen, useBotDetailsOpen } from '../../lib/botDetailsPanel'
import { AgentAvatar } from '../agent/AgentAvatar'
import { useBypassControl } from '../agent/panel/sessionBypass'
import { sessionDesktopsOf } from '../agent/panel/shells'
import { PresenceTag } from '../agent/PresenceTag'
import { ChatSummaryPanel } from '../agent/summary/ChatSummaryPanel'
import { useChatSummaryShortcut } from '../agent/summary/useChatSummaryShortcut'
import { useSessionInputRequests } from '../agent/summary/useSessionInputRequests'
import { iconButton } from '../secondary-sidebar/rows'
import { useAgentSessions } from '../sidebar/agentSessions'

import { BotAccessSection } from './BotAccessSection'
import { botOfChannel } from './botChats'
import { BotDetailsCard } from './BotDetailsCard'
import { ChatHeaderIcon } from './channelParts'
import { ChiefCommunication } from './ChiefCommunication'

import type { ChannelAgent, ChannelFace } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { CredentialSelectorControl } from '../agent/panel/credentialSections'

/** A Bot chat's face and name: one button for the Bot's details beside the chat, as ⌘I is. */
function BotDetailsToggle({
  bot,
  faces,
  title,
  visible,
}: {
  bot: string
  faces?: ChannelFace[]
  title: string
  visible: boolean
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const open = useBotDetailsOpen(bot)
  const paneActive = useWorkspacePane()?.active !== false

  // A Task opened over the chat leaves it inert and takes ⌘I for its own panel.
  useChatSummaryShortcut(visible && paneActive, () => {
    if (ref.current?.closest('[inert]')) return false
    setBotDetailsOpen(!open)

    return true
  })

  return (
    <button
      ref={ref}
      type="button"
      data-summary-toggle
      aria-expanded={open}
      aria-label={t('Bot details')}
      onClick={() => setBotDetailsOpen(!open)}
      className="titlebar-no-drag -ml-1 flex h-7 min-w-0 shrink items-center gap-2 rounded-lg pr-2 pl-1 text-main outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus aria-expanded:bg-state-selected"
    >
      <ChatHeaderIcon faces={faces} title={title} loading={false} />
      <span className="min-w-0 truncate">{title}</span>
    </button>
  )
}

/** A chat's face and name in its header; a Bot's open the Bot's details. */
export function ChannelHeading({
  chat,
  title,
  visible,
}: {
  /** Undefined while the chat loads. */
  chat: { faces?: ChannelFace[]; group?: true } | undefined
  title: string
  visible: boolean
}) {
  const bot = botOfChannel(chat)
  const sidebar = useConversationSidebar()

  if (bot && !sidebar)
    return <BotDetailsToggle bot={bot} faces={chat?.faces} title={title} visible={visible} />

  return (
    <>
      <ChatHeaderIcon faces={chat?.faces} title={title} loading={!chat} />
      <span className="min-w-0 truncate text-main">{title}</span>
    </>
  )
}

/** The Task summary panel of the Bot's own session, led by a card of the Bot. `loading`: the chat has not loaded yet. */
export function BotDetailsPanel({
  teamId,
  bot,
  sidebarOwner,
  routineAction,
  title,
  agents,
  needsRuntime,
  loading,
  owned,
  botState,
  onOpenTask,
  onEdited,
  onOpenSession,
  onOpenLink,
  onOpenQuestion,
  credentials,
}: {
  teamId: string
  bot: string
  sidebarOwner?: string
  routineAction?: React.ReactNode
  title: string
  agents: ChannelAgent[]
  needsRuntime: boolean
  loading: boolean
  owned: boolean
  botState: RuntimeExecution | undefined
  onOpenTask?: (sessionId: string) => void
  onEdited: () => void
  onOpenSession: (sessionId: string) => void
  onOpenLink?: (href: string) => void
  onOpenQuestion: (id: string) => void
  /** The Bot's selection, for its Access section; undefined until it loads. */
  credentials: CredentialSelectorControl | undefined
}) {
  const bypassControl = useBypassControl(bot)
  const inputQueue = useSessionInputRequests(bot, teamId)
  // The sidebar's row of the Bot stands in until the chat loads.
  const listed = useAgentSessions(teamId).data?.find((row) => row.sessionId === bot)
  const agent = agents.find((face) => face.sessionId === bot) ?? {
    presence: undefined,
    avatar: listed?.avatar,
    avatarBackground: listed?.avatarBackground,
    isChiefOfStaff: listed?.isChiefOfStaff,
    provider: listed?.agentRuntime,
  }

  return (
    <ChatSummaryPanel
      sidebarOwner={sidebarOwner}
      routineAction={routineAction}
      onOpen={() => setBotDetailsOpen(true)}
      open={useBotDetailsOpen(bot)}
      label={t('Bot details')}
      onClose={() => setBotDetailsOpen(false)}
      onDismiss={() => dismissBotDetails(bot)}
      sessionId={bot}
      teamId={teamId}
      onOpenLink={(url) => onOpenLink?.(url)}
      onOpenSession={onOpenSession}
      onOpenRequest={(sessionId, target) =>
        target?.toolCallId ? onOpenQuestion(target.toolCallId) : onOpenSession(sessionId)
      }
      requests={inputQueue.requests}
      requestsLoaded={inputQueue.loaded}
      requestsFailed={inputQueue.failed}
      botIdentity={
        <>
          <div className="relative -mt-8 shrink-0 rounded-full bg-[rgb(var(--color-surface-sheet))] p-1">
            <AgentAvatar
              agentId={bot}
              avatar={agent.avatar}
              avatarBackground={agent.avatarBackground}
              provider={agent.provider}
              size={64}
              showBadge={false}
            />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[18px] tracking-tight font-semibold text-main">{title}</h2>
            <div className="flex items-center gap-2 text-xs text-tertiary [&>span]:px-0">
              {needsRuntime
                ? t('Setup required')
                : agent.presence && <PresenceTag presence={agent.presence} />}
              {agent.isChiefOfStaff && <span>{t('Chief of Staff')}</span>}
            </div>
          </div>
          {onOpenTask && (
            <button
              type="button"
              className={iconButton}
              aria-label={t('Open Task')}
              title={t('Open Task')}
              onClick={() => onOpenTask(bot)}
            >
              <ListTodo className="size-4" />
            </button>
          )}
        </>
      }
      access={
        <BotAccessSection credentials={credentials} bypassControl={bypassControl} owned={owned} />
      }
      lead={
        <>
          <BotDetailsCard
            teamId={teamId}
            bot={bot}
            title={title}
            agent={agent}
            runtimeLabel={listed?.runtimeLabel}
            needsRuntime={needsRuntime}
            loading={loading && !listed}
            owned={owned}
            canOpenDesktop={
              !sidebarOwner &&
              sessionDesktopsOf(teamId, { runtimeState: botState, foreign: !owned }).canOpen ===
                true
            }
            onEdited={onEdited}
          />
          {owned && <ChiefCommunication teamId={teamId} botId={bot} />}
        </>
      }
    />
  )
}
