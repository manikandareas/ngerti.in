import { useState } from 'react'

import { api } from '../../api'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { SettingsGroup, SettingsRow } from './shared'
import { adminOnlyText } from './adminOnlyText'
import { useAdminName } from './useAdminName'

import type { TeamShareDefault } from '../../lib/bindingShare'
import type { AtlasTeam } from '../../types'

/** Whether connections members add from now on start shared with the whole team. */
export function BindingShareDefaultCard({
  team,
  onTeamUpdated,
}: {
  team: AtlasTeam & TeamShareDefault
  onTeamUpdated: (team: AtlasTeam) => void
}) {
  const isAdmin = team.role === 'ADMINISTRATOR'
  const shared = team.bindingShareDefault === 'team'
  const [saving, setSaving] = useState(false)
  const admin = useAdminName(team.id, !isAdmin)

  async function toggle(next: boolean) {
    if (saving || !isAdmin) return
    setSaving(true)
    try {
      onTeamUpdated(await api.atlasSetTeamBindingShareDefault(team.id, next ? 'team' : 'private'))
    } catch (err) {
      toast.apiError(t('Could not update the default for new connections'), err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsGroup
      title={t('New connections')}
      description={t(
        'New connections start private to the member who adds them. Turn this on to share them with everyone by default; cloud accounts, clusters and other high-privilege connections still start private.',
      )}
    >
      <SettingsRow
        label={t('Share new connections with everyone in the team')}
        description={isAdmin ? undefined : adminOnlyText(admin)}
      >
        <Switch
          checked={shared}
          disabled={!isAdmin || saving}
          label={t('Share new connections with everyone in the team')}
          onChange={(next) => void toggle(next)}
        />
      </SettingsRow>
    </SettingsGroup>
  )
}
