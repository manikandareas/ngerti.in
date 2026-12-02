import { clsx } from 'clsx'
import { Monitor, Pencil } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { openSessionDesktop } from '../../app/workspace/openSessionDesktop'
import { t } from '../../i18n'
import { AgentAvatar } from '../agent/AgentAvatar'
import { RenameConversationDialog } from '../agent/panel/ConversationTitleEditor'
import { AgentProviderIcon } from '../agent/panel/icons'
import { threadRuntimeName } from '../agent/panel/threadBadges'
import { PresenceTag } from '../agent/PresenceTag'
import { sectionClass } from '../agent/summary/ChatSummaryRows'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import type { AgentFace } from '../../api/agent-types'
import type { CSSProperties } from 'react'

/** The Bot itself, first in its chat's details: who it is, where it runs, and its Task and Desktop. */
export function BotDetailsCard({
  teamId,
  bot,
  title,
  agent,
  runtimeLabel,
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
      <section
        aria-busy="true"
        className={clsx(sectionClass, 'flex flex-col items-center gap-3 pt-5')}
      >
        <span className="size-[72px] rounded-full bg-state-hover" />
        <span className="h-4 w-24 rounded bg-state-hover" />
      </section>
    )

  return (
    <section
      aria-label={title}
      className={clsx(
        sectionClass,
        'relative flex flex-col items-center pt-5 text-center chat-redesign-profile',
      )}
    >
      <div
        className="cb-px-stage cb-px-tile flex w-full justify-center py-7"
        style={
          {
            '--cb-tint': `var(--color-avatar-${agent?.avatarBackground && agent.avatarBackground !== 'none' ? agent.avatarBackground : 'slate'})`,
          } as CSSProperties
        }
      >
        <AgentAvatar
          agentId={bot}
          avatar={agent?.avatar}
          avatarBackground={agent?.avatarBackground}
          provider={agent?.provider}
          size={72}
        />
      </div>
      <p className="mt-3 max-w-full truncate px-6 text-[15px] font-semibold text-main">{title}</p>
      {agent?.isChiefOfStaff && (
        <p className="text-[12px] font-medium text-secondary">{t('Chief of Staff')}</p>
      )}
      {agent?.presence && <PresenceTag presence={agent.presence} />}
      {runsOn && (
        <p className="max-w-full truncate text-[12px] leading-5 text-tertiary">{runsOn}</p>
      )}
      {(onOpenTask !== undefined || canOpenDesktop || owned) && (
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {onOpenTask && (
            <Button variant="secondary" size="sm" title={t('Open session')} onClick={onOpenTask} className="chat-profile-tile">
              <AgentProviderIcon provider={agent?.provider} className="size-3.5" />
              {t('Task')}
            </Button>
          )}
          {canOpenDesktop && (
            <Button
              variant="secondary"
              size="sm"
              className="chat-profile-tile"
              onClick={() => {
                openSessionDesktop(teamId, bot, api.openSessionDesktop).catch((error: unknown) =>
                  toast.apiError(t('Could not open the desktop'), error),
                )
              }}
            >
              <Monitor className="size-3.5" />
              {t('Desktop')}
            </Button>
          )}
          {owned && (
            <Button variant="secondary" size="sm" aria-label={t('Edit Bot')} className="chat-profile-tile" onClick={() => setEditing(true)}><Pencil className="size-3.5" />{t('Edit')}</Button>
          )}
        </div>
      )}
      {editing && (
        <RenameConversationDialog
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
