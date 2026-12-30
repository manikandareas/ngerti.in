import { ChevronRight, Monitor, Pencil } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { openSessionDesktop } from '../../app/workspace/openSessionDesktop'
import { t } from '../../i18n'
import { AgentAvatar } from '../agent/AgentAvatar'
import { threadRuntimeName } from '../agent/panel/threadBadges'
import { PresenceTag } from '../agent/PresenceTag'
import { EditBotDialog } from '../secondary-sidebar/EditBotDialog'
import { toast } from '../ui/toast'

import type { AgentFace } from '../../api/agent-types'

export function BotIdentity({
  teamId,
  bot,
  title,
  agent,
  runtimeLabel,
  needsRuntime = false,
  owned,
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
  canOpenDesktop: boolean
  onEdited: () => void
}) {
  const runsOn = threadRuntimeName(agent.provider, runtimeLabel)
  const desktop = !needsRuntime && canOpenDesktop

  return (
    <>
      {desktop && (
        <button
          type="button"
          className="bot-panel-action absolute right-0 top-0"
          aria-label={t('Desktop')}
          title={t('Desktop')}
          onClick={() =>
            void openSessionDesktop(teamId, bot, api.openSessionDesktop).catch((error: unknown) =>
              toast.apiError(t('Could not open the desktop'), error),
            )
          }
        >
          <Monitor className="size-4" />
        </button>
      )}
      <div className="group relative my-1">
        <AgentAvatar
          agentId={bot}
          avatar={agent.avatar}
          avatarBackground={agent.avatarBackground}
          provider={agent.provider}
          size={72}
          showBadge={false}
        />
        {owned && <BotEditButton bot={bot} teamId={teamId} title={title} onEdited={onEdited} />}
      </div>
      <h2
        title={title}
        className="max-w-full truncate text-center text-[18px] font-semibold tracking-tight text-main"
      >
        {title}
      </h2>
      <div className="flex max-w-full flex-wrap items-center justify-center gap-x-2 text-xs text-tertiary empty:hidden [&>span]:px-0">
        {needsRuntime
          ? t('Setup required')
          : agent.presence && <PresenceTag presence={agent.presence} />}
        {agent.isChiefOfStaff && <span>{t('Chief of Staff')}</span>}
        {!needsRuntime && runsOn && <span className="sr-only">{runsOn}</span>}
      </div>
    </>
  )
}

export function BotEditButton({
  teamId,
  bot,
  title,
  onEdited,
  asRow,
}: {
  teamId: string
  bot: string
  title: string
  onEdited: () => void
  asRow?: boolean
}) {
  const [editing, setEditing] = useState(false)

  return (
    <>
      {asRow ? (
        <button type="button" className="bot-setting-row" onClick={() => setEditing(true)}>
          <span>{t('Profile')}</span>
          <span className="ml-auto truncate text-secondary">{title}</span>
          <ChevronRight className="size-4 shrink-0 text-secondary" />
        </button>
      ) : (
        <button
          type="button"
          aria-label={t('Edit Bot')}
          title={t('Edit Bot')}
          onClick={() => setEditing(true)}
          className="absolute inset-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          <span className="absolute bottom-0 right-0 grid size-6 place-items-center rounded-full border border-line-subtle bg-surface-sheet text-secondary transition-opacity group-hover:text-main [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
            <Pencil className="size-3" />
          </span>
        </button>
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
