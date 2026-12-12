import { ListTodo, Monitor, Pencil } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { openSessionDesktop } from '../../app/workspace/openSessionDesktop'
import { t } from '../../i18n'
import { AgentAvatar } from '../agent/AgentAvatar'
import { AgentProviderIcon } from '../agent/panel/icons'
import { threadRuntimeName } from '../agent/panel/threadBadges'
import { PresenceTag } from '../agent/PresenceTag'
import { iconButton } from '../secondary-sidebar/rows'
import { EditBotDialog } from '../secondary-sidebar/EditBotDialog'
import { Tooltip } from '../ui/tooltip'
import { toast } from '../ui/toast'

import type { AgentFace } from '../../api/agent-types'

/** The Bot itself, first in its chat's details: who it is, where it runs, and its Task and Desktop. */
export function BotDetailsCard({
  teamId,
  bot,
  title,
  agent,
  runtimeLabel,
  needsRuntime = false,
  loading = false,
  owned,
  onOpenTask,
  canOpenDesktop,
  onEdited,
}: {
  teamId: string
  bot: string
  title: string
  agent?: AgentFace
  runtimeLabel?: string
  needsRuntime?: boolean
  loading?: boolean
  owned: boolean
  onOpenTask?: () => void
  canOpenDesktop: boolean
  onEdited: () => void
}) {
  const [editing, setEditing] = useState(false)
  const runsOn = threadRuntimeName(agent?.provider, runtimeLabel)

  if (loading)
    return (
      <section aria-busy="true" className="flex flex-col items-center gap-3 pt-5">
        <span className="size-[72px] rounded-full bg-state-hover" />
        <span className="h-4 w-24 rounded bg-state-hover" />
      </section>
    )

  return (
    <section
      aria-label={title}
      className="relative flex shrink-0 flex-col items-center px-4 pt-8 pb-2 text-center"
    >
      <div className="absolute top-0 right-0 flex items-center gap-0.5">
        {onOpenTask && (
          <Tooltip side="bottom" content={t('Open Task')}>
            <button
              type="button"
              aria-label={t('Open Task')}
              onClick={onOpenTask}
              className={iconButton}
            >
              <ListTodo className="size-4" />
            </button>
          </Tooltip>
        )}
        {!needsRuntime && canOpenDesktop && (
          <Tooltip side="bottom" content={t('Desktop')}>
            <button
              type="button"
              aria-label={t('Desktop')}
              className={iconButton}
              onClick={() =>
                void openSessionDesktop(teamId, bot, api.openSessionDesktop).catch(
                  (error: unknown) => toast.apiError(t('Could not open the desktop'), error),
                )
              }
            >
              <Monitor className="size-4" />
            </button>
          </Tooltip>
        )}
        {owned && (
          <Tooltip side="bottom" content={t('Edit Bot')}>
            <button
              type="button"
              aria-label={t('Edit Bot')}
              onClick={() => setEditing(true)}
              className={iconButton}
            >
              <Pencil className="size-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
      <span
        className="relative flex rounded-full p-2"
        style={{
          background: `rgba(var(--color-avatar-${agent?.avatarBackground && agent.avatarBackground !== 'none' ? agent.avatarBackground : 'slate'}),0.3)`,
        }}
      >
        <AgentAvatar
          agentId={bot}
          avatar={agent?.avatar}
          avatarBackground={agent?.avatarBackground}
          provider={agent?.provider}
          size={84}
          showBadge={false}
        />
        {!needsRuntime && agent?.presence && (
          <span
            className={`absolute bottom-[12%] right-[12%] size-3.5 rounded-full ring-[3px] ring-[rgb(var(--color-surface-sheet))] ${agent.presence.state === 'offline' ? 'bg-line-control' : 'bg-success'}`}
          />
        )}
      </span>
      <h2 className="mt-2 w-full truncate text-[17px] font-semibold text-main">{title}</h2>
      <p className="flex items-center justify-center gap-1.5 text-[12px] text-tertiary">
        {needsRuntime ? (
          t('Setup required')
        ) : (
          <>
            <AgentProviderIcon provider={agent?.provider} className="size-3.5" />
            {runsOn}
          </>
        )}
        {agent?.isChiefOfStaff && <span>· {t('Chief of Staff')}</span>}
      </p>
      {!needsRuntime && agent?.presence && <PresenceTag presence={agent.presence} />}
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
    </section>
  )
}
