import { ListTodo, Monitor, Pencil } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { openSessionDesktop } from '../../app/workspace/openSessionDesktop'
import { t } from '../../i18n'
import { AgentAvatar } from '../agent/AgentAvatar'
import { AgentProviderIcon } from '../agent/panel/icons'
import { threadRuntimeName } from '../agent/panel/threadBadges'
import { EditBotDialog } from '../secondary-sidebar/EditBotDialog'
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
    return <div aria-busy="true" className="h-16 animate-pulse rounded-xl bg-state-hover" />

  return (
    <section aria-label={title} className="min-w-0">
      <div className="flex min-w-0 items-center gap-3 px-1">
        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-state-hover">
          <AgentAvatar
            agentId={bot}
            avatar={agent?.avatar}
            avatarBackground={agent?.avatarBackground}
            provider={agent?.provider}
            size={84}
            showBadge={false}
          />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-main">{title}</h2>
          <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-tertiary">
            {needsRuntime ? (
              t('Setup required')
            ) : (
              <>
                <AgentProviderIcon provider={agent?.provider} className="size-3.5 shrink-0" />
                <span className="truncate" title={runsOn ?? undefined}>
                  {runsOn}
                </span>
              </>
            )}
            {agent?.isChiefOfStaff && <span className="truncate">{t('Chief of Staff')}</span>}
          </p>
        </div>
        {owned && (
          <button
            type="button"
            aria-label={t('Edit Bot')}
            onClick={() => setEditing(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-state-selected px-3 py-2 text-xs font-medium text-main hover:bg-state-hover"
          >
            <Pencil className="size-3.5" />
            {t('Edit')}
          </button>
        )}
      </div>
      {(onOpenTask || (!needsRuntime && canOpenDesktop)) && (
        <div className="mt-3 flex flex-wrap items-center gap-3 px-1 text-xs text-secondary">
          {onOpenTask && (
            <button
              type="button"
              aria-label={t('Open Task')}
              onClick={onOpenTask}
              className="flex items-center gap-2 py-1 hover:text-main"
            >
              <ListTodo className="size-3.5" />
              {t('Open Task')}
            </button>
          )}
          {!needsRuntime && canOpenDesktop && (
            <button
              type="button"
              aria-label={t('Desktop')}
              className="flex items-center gap-2 py-1 hover:text-main"
              onClick={() =>
                void openSessionDesktop(teamId, bot, api.openSessionDesktop).catch(
                  (error: unknown) => toast.apiError(t('Could not open the desktop'), error),
                )
              }
            >
              <Monitor className="size-3.5" />
              {t('Desktop')}
            </button>
          )}
        </div>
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
    </section>
  )
}
