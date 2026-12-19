import { ListTodo, Monitor, Pencil } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { openSessionDesktop } from '../../app/workspace/openSessionDesktop'
import { t } from '../../i18n'
import { AgentAvatar } from '../agent/AgentAvatar'
import { AgentProviderIcon } from '../agent/panel/icons'
import { threadRuntimeName } from '../agent/panel/threadBadges'
import { PresenceTag } from '../agent/PresenceTag'
import { EditBotDialog } from '../secondary-sidebar/EditBotDialog'
import { toast } from '../ui/toast'

import type { AgentFace } from '../../api/agent-types'

const heroAction =
  'bot-hero-action px-corners flex size-8 items-center justify-center text-main outline-none focus-visible:ring-2 focus-visible:ring-line-focus'

/** The Bot at the top of its details: a pixel-framed avatar over the landscape, its name, presence and where it runs. */
export function BotIdentity({
  teamId,
  bot,
  title,
  agent,
  runtimeLabel,
  needsRuntime = false,
  owned,
  onOpenTask,
  canOpenDesktop,
  onEdited,
}: {
  teamId: string
  bot: string
  title: string
  agent: AgentFace
  runtimeLabel?: string
  needsRuntime?: boolean
  owned: boolean
  onOpenTask?: (sessionId: string) => void
  canOpenDesktop: boolean
  onEdited: () => void
}) {
  const [editing, setEditing] = useState(false)
  const runsOn = threadRuntimeName(agent.provider, runtimeLabel)
  const desktop = !needsRuntime && canOpenDesktop

  return (
    <>
      {(onOpenTask || desktop) && (
        <div className="absolute right-4 top-2.5 flex gap-1.5">
          {desktop && (
            <button
              type="button"
              className={heroAction}
              aria-label={t('Desktop')}
              title={t('Desktop')}
              onClick={() =>
                void openSessionDesktop(teamId, bot, api.openSessionDesktop).catch(
                  (error: unknown) => toast.apiError(t('Could not open the desktop'), error),
                )
              }
            >
              <Monitor className="size-4" />
            </button>
          )}
          {onOpenTask && (
            <button
              type="button"
              className={heroAction}
              aria-label={t('Open Task')}
              title={t('Open Task')}
              onClick={() => onOpenTask(bot)}
            >
              <ListTodo className="size-4" />
            </button>
          )}
        </div>
      )}
      <div className="bot-avatar relative -mt-14 shrink-0">
        <div className="bot-avatar-frame px-corners p-1">
          <AgentAvatar
            agentId={bot}
            avatar={agent.avatar}
            avatarBackground={agent.avatarBackground}
            provider={agent.provider}
            size={96}
            showBadge={false}
          />
        </div>
        {owned && (
          <button
            type="button"
            aria-label={t('Edit Bot')}
            title={t('Edit Bot')}
            onClick={() => setEditing(true)}
            className={`${heroAction} absolute -bottom-1 -right-2`}
          >
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
      <h2 className="mt-3 max-w-full truncate text-center text-[20px] font-semibold tracking-tight text-main">
        {title}
      </h2>
      <div className="mt-0.5 flex max-w-full flex-wrap items-center justify-center gap-x-2 text-[13px] text-tertiary [&>span]:px-0">
        {needsRuntime
          ? t('Setup required')
          : agent.presence && <PresenceTag presence={agent.presence} />}
        {agent.isChiefOfStaff && <span>{t('Chief of Staff')}</span>}
      </div>
      {!needsRuntime && runsOn && (
        <p className="mt-1 flex max-w-full items-center gap-1.5 text-xs text-tertiary">
          <AgentProviderIcon provider={agent.provider} className="size-3.5 shrink-0" />
          <span className="truncate" title={runsOn}>
            {runsOn}
          </span>
        </p>
      )}
      {editing && (
        <EditBotDialog
          sessionId={bot}
          teamId={teamId}
          title={title}
          onClose={() => {
            setEditing(false)
            onEdited()
          }}
        />
      )}
    </>
  )
}
