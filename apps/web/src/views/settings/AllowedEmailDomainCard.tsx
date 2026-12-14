import { useState } from 'react'

import { api } from '../../api'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { SettingsGroup, SettingsRow } from './shared'
import { adminOnlyText } from './adminOnlyText'
import { useAdminName } from './useAdminName'

import type { AtlasTeam } from '../../types'

// Workspace discovery by email domain: when enabled, anyone who signs in with
// a verified email on the workspace's allowed domain is offered membership.
// The domain is always the acting admin's own email domain (enforced by the
// backend too) — it is never typed in free-form.
export function AllowedEmailDomainCard({
  team,
  userEmail,
  onTeamUpdated,
}: {
  team: AtlasTeam
  userEmail: string
  onTeamUpdated: (team: AtlasTeam) => void
}) {
  const isAdmin = team.role === 'ADMINISTRATOR'
  const storedDomains = team.allowedEmailDomains ?? []
  const enabled = storedDomains.length > 0
  const userDomain = userEmail.includes('@')
    ? userEmail.slice(userEmail.lastIndexOf('@') + 1).toLowerCase()
    : ''
  // When disabled, previewing the viewer's own domain only makes sense for an
  // admin (it's the domain that WOULD be enabled); for other members it would
  // imply the workspace is tied to their domain when it isn't.
  const displayDomains = enabled ? storedDomains : isAdmin && userDomain ? [userDomain] : []
  const [saving, setSaving] = useState(false)
  const admin = useAdminName(team.id, !isAdmin)

  async function toggle(next: boolean) {
    if (saving || !isAdmin) return
    setSaving(true)
    try {
      const updated = await api.atlasSetTeamEmailDomainDiscovery(team.id, next)

      onTeamUpdated(updated)
    } catch (err) {
      toast.apiError(t('Could not update allowed email domains'), err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsGroup
      title={t('Allowed email domains')}
      description={t(
        "Let anyone who signs in with a verified email on your company domain discover and join this workspace. Public email providers (like gmail.com) can't be used.",
      )}
    >
      <SettingsRow
        label={
          <span className="font-mono text-[12.5px]">
            {displayDomains.map((domain) => `@${domain}`).join(', ') || '—'}
          </span>
        }
        description={
          !isAdmin
            ? `${enabled ? t('Teammates on this domain can join this workspace.') : t('Disabled for this workspace.')} ${adminOnlyText(admin)}`
            : enabled
              ? t('Teammates on this domain can join this workspace.')
              : t('Your email domain, taken from your account.')
        }
      >
        <Switch
          checked={enabled}
          disabled={!isAdmin || saving}
          label={enabled ? t('Disable domain discovery') : t('Enable domain discovery')}
          onChange={(next) => void toggle(next)}
        />
      </SettingsRow>
    </SettingsGroup>
  )
}
