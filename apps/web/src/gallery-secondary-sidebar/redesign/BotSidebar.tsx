// Redesign: a Bot chat's details and its workspace dock as one sidebar with tabs.
import { clsx } from 'clsx'
import { ListTodo, Pencil } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { useBypassControl } from '../../components/agent/panel/sessionBypass'
import { threadRuntimeName } from '../../components/agent/panel/threadBadges'
import { useChatSummary } from '../../components/agent/summary/useChatSummary'
import { useSessionInputRequests } from '../../components/agent/summary/useSessionInputRequests'
import { useBotChatQuestions } from '../../components/channels/useBotChatQuestions'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { useAgentAvatarBackground } from '../../lib/agentAvatarChoices'
import { BOT, TEAM } from '../fixtures'

import { EditBotDialog } from './EditBotDialog'
import { ComputerPane } from './ComputerPane'
import { FilesPane } from './FilesPane'
import { BrowserPane } from './panes'
import { AccessToggle, GoalsSection, InputSection, RoutineSection, ToolsSection } from './sections'
import { Sidebar } from './Sidebar'
import { iconButton } from '../../components/secondary-sidebar/rows'
import { TerminalPane } from './TerminalPane'

const TABS = ['Agent', 'Files', 'Computer', 'Browser', 'Terminal'] as const

type Tab = (typeof TABS)[number]

/**
 * The Bot's standing instructions, edited right where they show.
 * shortcut: the edit stays in this view, as the web API has no call that saves a Bot's
 * instructions; wire it in when one exists.
 */
function InstructionNote({ text }: { text: string }) {
  const [saved, setSaved] = useState<string>()
  const [draft, setDraft] = useState<string>()
  const value = saved ?? text

  if (draft !== undefined) {
    const save = () => {
      setSaved(draft.trim())
      setDraft(undefined)
      toast.success('Instructions saved')
    }

    return (
      <div className="mt-3 w-full text-left">
        <textarea
          autoFocus
          aria-label="Instructions"
          rows={5}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setDraft(undefined)
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) save()
          }}
          className="w-full resize-none rounded-2xl bg-transparent px-3.5 py-2.5 text-[13px] leading-5 text-main ring-1 ring-line-control outline-none focus:ring-line-active"
        />
        <div className="mt-1.5 flex items-center gap-1">
          <span className="mr-auto flex items-center gap-1.5 pl-1 text-[11px] text-tertiary">
            <Kbd combo="mod+enter" /> to save
          </span>
          <Button variant="ghost" size="sm" onClick={() => setDraft(undefined)}>
            Cancel
          </Button>
          <Button size="sm" onClick={save}>
            Save
          </Button>
        </div>
      </div>
    )
  }

  return (
    <button
      type="button"
      title="Edit instructions"
      onClick={() => setDraft(value)}
      className="group relative mt-3 w-full rounded-2xl px-3.5 py-2.5 text-center text-[13px] leading-5 text-secondary transition-colors hover:bg-state-hover"
    >
      <span className={clsx('line-clamp-3', !value && 'text-tertiary')}>
        {value || 'Add instructions…'}
      </span>
      <Pencil className="absolute top-2 right-2 size-3 text-tertiary opacity-0 transition-opacity group-hover:opacity-100" />
    </button>
  )
}

/** Who the Bot is, large, with what it was told to do right under its name. */
function Hero({ onEdit, onOpenTask }: { onEdit: () => void; onOpenTask: () => void }) {
  const { conversation } = useChatSummary(BOT, TEAM)
  const listed = useAgentSessions(TEAM).data?.find((row) => row.sessionId === BOT)
  // A tint picked in this app since the list loaded wins, as on the avatar itself.
  const background = useAgentAvatarBackground(BOT) ?? listed?.avatarBackground

  return (
    <header className="relative flex shrink-0 flex-col items-center px-5 pt-8 pb-5 text-center">
      <div className="absolute top-2 right-2 flex items-center gap-0.5">
        <Tooltip side="bottom" content="Open Task">
          <button type="button" aria-label="Open Task" onClick={onOpenTask} className={iconButton}>
            <ListTodo className="size-4" />
          </button>
        </Tooltip>
        <Tooltip side="bottom" content="Edit Bot">
          <button type="button" aria-label="Edit Bot" onClick={onEdit} className={iconButton}>
            <Pencil className="size-3.5" />
          </button>
        </Tooltip>
      </div>
      {/* The avatar's own tint, as the chat's bubbles wear it; None falls back to slate. */}
      <span
        className="relative flex rounded-full p-2 transition-colors"
        style={{
          background: `rgba(var(--color-avatar-${!background || background === 'none' ? 'slate' : background}), 0.3)`,
        }}
      >
        <AgentAvatar
          agentId={BOT}
          avatar={listed?.avatar}
          avatarBackground={background ?? undefined}
          provider={listed?.agentRuntime}
          size={84}
          showBadge={false}
        />
        <span className="absolute right-[12%] bottom-[12%] size-3.5 rounded-full bg-success ring-[3px] ring-[rgb(var(--color-surface-sheet))]" />
      </span>
      <h2 className="mt-2 w-full truncate text-[17px] font-semibold text-main">
        {conversation?.title ?? listed?.title ?? 'Bot'}
      </h2>
      <p className="flex items-center justify-center gap-1.5 text-[12px] text-tertiary">
        <AgentProviderIcon provider={listed?.agentRuntime} className="size-3.5" />
        {threadRuntimeName(listed?.agentRuntime, listed?.runtimeLabel)}
        {listed?.isChiefOfStaff && <span>· Chief of Staff</span>}
      </p>
      <InstructionNote text={conversation?.instructions ?? ''} />
    </header>
  )
}

function AgentTab({ onOpenTask }: { onOpenTask: () => void }) {
  const [editing, setEditing] = useState(false)
  const { conversation } = useChatSummary(BOT, TEAM)
  const inputs = useSessionInputRequests(BOT, TEAM)
  const bypass = useBypassControl(BOT)
  const { credentials } = useBotChatQuestions(TEAM, BOT, true, () => onOpenTask(), false)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-6">
      <Hero onEdit={() => setEditing(true)} onOpenTask={onOpenTask} />
      <div className="ssr-stack flex shrink-0 flex-col">
        <InputSection requests={inputs.requests} onOpen={onOpenTask} />
        <GoalsSection sessionId={BOT} />
        <RoutineSection sessionId={BOT} />
        <ToolsSection credentials={credentials} />
        <AccessToggle bypass={bypass} />
      </div>
      {editing && (
        <EditBotDialog
          sessionId={BOT}
          teamId={TEAM}
          title={conversation?.title ?? 'Bot'}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  )
}

/** Replaces both Bot details and the workspace dock beside a Bot chat. */
export function BotSidebar({ onOpenTask }: { onOpenTask: () => void }) {
  const [tab, setTab] = useState<Tab>('Agent')

  return (
    <Sidebar label="Bot sidebar" replaces="Bot details" tabs={TABS} tab={tab} onSelect={setTab}>
      {tab === 'Agent' && <AgentTab onOpenTask={onOpenTask} />}
      {tab === 'Files' && <FilesPane sessionId={BOT} />}
      {tab === 'Computer' && <ComputerPane sessionId={BOT} />}
      {tab === 'Browser' && <BrowserPane />}
      {tab === 'Terminal' && <TerminalPane />}
    </Sidebar>
  )
}
