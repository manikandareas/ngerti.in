import { useState } from 'react'

import { api } from '../../api'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { AtlasTeam } from '../../types'

/** Single-org admin policy; the server only sends the field on such servers. */
export function PersonalComputersPolicy({ team }: { team: AtlasTeam }) {
  const [allowed, setAllowed] = useState(team.allowPersonalComputers !== false)
  const [saving, setSaving] = useState(false)

  if (team.allowPersonalComputers === undefined || team.role !== 'ADMINISTRATOR') return null

  async function toggle(next: boolean) {
    if (saving) return
    setSaving(true)
    try {
      setAllowed(
        (await api.atlasSetTeamPersonalComputers(team.id, next)).allowPersonalComputers !== false,
      )
    } catch (err) {
      toast.apiError(t('Could not update this setting'), err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex items-center gap-4 rounded-lg border border-line-control/70 bg-surface px-4 py-3">
      <div className="min-w-0 flex-1 text-[13px] text-main">
        {t('Allow members to connect personal computers')}
      </div>
      <Switch
        checked={allowed}
        disabled={saving}
        label={t('Allow members to connect personal computers')}
        onChange={(next) => void toggle(next)}
      />
    </div>
  )
}
