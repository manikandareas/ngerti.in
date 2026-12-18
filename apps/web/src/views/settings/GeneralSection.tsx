import clsx from 'clsx'
import { Copy as CopyIcon, Check as CheckIcon, History } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Avatar } from '../../components/Avatar'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { UiIcon } from '../../components/ui/ui-icon'
import { t } from '../../i18n'

import { AllowedEmailDomainCard } from './AllowedEmailDomainCard'
import { AvatarPicker } from './AvatarPicker'
import { BindingShareDefaultCard } from './BindingShareDefaultCard'
import { DangerZone } from './DangerZone'
import { DataMigrationCard } from './DataMigrationCard'
import { GoogleOAuthClientCard } from './GoogleOAuthClientCard'
import { SectionHeader, SettingsGroup, SettingsRow } from './shared'
import { rowInputClasses } from './styles'
import { useAdminName } from './useAdminName'

import type { AtlasTeam } from '../../types'
import type { FormEvent } from 'react'

// Click-to-copy team id — needed verbatim for things like the AWS role trust
// policy's `sub` condition, so make it copyable instead of select-and-drag.
function CopyableTeamId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(id)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Local clipboard failure — never an atlas error, so hand-author it.
      toast.error(t('Could not copy team ID'), t('Clipboard was blocked.'))
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      title={t('Copy team ID')}
      className="group flex items-center gap-1.5 min-w-0 max-w-full text-[12.5px] text-tertiary hover:text-secondary transition-colors"
    >
      <span className="truncate font-mono">{id}</span>
      <UiIcon
        size={16}
        icon={copied ? CheckIcon : CopyIcon}
        className={clsx(
          'w-4 h-4 flex-shrink-0',
          copied ? 'text-primary' : 'opacity-0 group-hover:opacity-100 transition-opacity',
        )}
      />
    </button>
  )
}

export function GeneralSection({
  team,
  userEmail,
  onTeamUpdated,
  onTeamRemoved,
  onAudit,
}: {
  team: AtlasTeam | undefined
  onAudit: () => void
  userEmail: string
  onTeamUpdated: (team: AtlasTeam) => void
  onTeamRemoved: (teamId: string) => void
}) {
  const [name, setName] = useState(team?.name ?? '')
  const [submitting, setSubmitting] = useState(false)

  const dirty = team ? name.trim() !== (team.name ?? '') : false
  // The backend lets administrators and editors rename the workspace or change its icon.
  const canEdit = team?.role !== 'VIEWER'
  const admin = useAdminName(team?.id, !canEdit)

  // The name saves when the field loses focus or on Enter, as in Linear.
  async function submit(e?: FormEvent) {
    e?.preventDefault()
    const trimmedName = name.trim()

    if (!team || !trimmedName || !dirty || submitting) return
    setSubmitting(true)
    try {
      const updated = await api.atlasUpdateTeam(team.id, { name: trimmedName })

      onTeamUpdated(updated)
      toast.success(t('Workspace updated'))
    } catch (err) {
      toast.apiError(t('Could not update workspace'), err)
    } finally {
      setSubmitting(false)
    }
  }

  if (!team) {
    return (
      <div>
        <SectionHeader title={t('General')} />
        <div className="text-[13px] text-tertiary">{t('No workspace selected.')}</div>
      </div>
    )
  }

  const askToEdit = admin
    ? t('Ask {name} or an editor to change the name or icon.', { name: admin })
    : t('Only administrators and editors can change the name or icon.')

  return (
    <div>
      <SectionHeader
        title={t('General')}
        actions={
          team.role === 'ADMINISTRATOR' && (
            <Button type="button" variant="secondary" size="sm" onClick={onAudit}>
              <UiIcon icon={History} size={14} />
              {t('Audit log')}
            </Button>
          )
        }
      />
      <form onSubmit={(e) => void submit(e)}>
        <SettingsGroup>
          <SettingsRow
            label={t('Workspace icon')}
            description={canEdit ? t('PNG, JPEG or WebP. Drop an image on the icon.') : askToEdit}
          >
            {canEdit ? (
              <AvatarPicker
                teamId={team.id}
                inline
                key={team.id}
                src={team.avatarUrl}
                name={name || team.name || t('Workspace')}
                kind="icon"
                onUpload={async (image) =>
                  onTeamUpdated(await api.atlasSetTeamAvatar(team.id, image))
                }
                onRemove={async () => onTeamUpdated(await api.atlasSetTeamAvatar(team.id, null))}
              />
            ) : (
              <Avatar
                teamId={team.id}
                src={team.avatarUrl}
                name={team.name || t('Workspace')}
                size={32}
                className="rounded-lg !shadow-none"
              />
            )}
          </SettingsRow>
          <SettingsRow label={t('Name')} htmlFor={canEdit ? 'workspace-name' : undefined}>
            {/* A viewer cannot rename the workspace: its name is text, not a field. */}
            {canEdit ? (
              <input
                id="workspace-name"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => void submit()}
                className={rowInputClasses}
              />
            ) : (
              <span className="truncate text-[13px] text-secondary">{team.name}</span>
            )}
          </SettingsRow>
          <SettingsRow
            label={t('Team ID')}
            description={t('Needed verbatim for things like a cloud role’s trust policy.')}
          >
            <CopyableTeamId id={team.id} />
          </SettingsRow>
        </SettingsGroup>
        <button type="submit" hidden />
      </form>

      <AllowedEmailDomainCard team={team} userEmail={userEmail} onTeamUpdated={onTeamUpdated} />
      <BindingShareDefaultCard team={team} onTeamUpdated={onTeamUpdated} />
      <div data-settings-row={t('Google OAuth client')}>
        <GoogleOAuthClientCard team={team} />
      </div>
      <DataMigrationCard team={team} />

      <DangerZone team={team} onTeamRemoved={onTeamRemoved} />
    </div>
  )
}
