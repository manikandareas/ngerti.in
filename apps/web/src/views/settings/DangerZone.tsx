import { useState } from 'react'

import { api } from '../../api'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { SettingsGroup, SettingsRow } from './shared'

import type { AtlasTeam } from '../../types'

// Owners disband the workspace; everyone else leaves it.
export function DangerZone({
  team,
  onTeamRemoved,
}: {
  team: AtlasTeam
  onTeamRemoved: (teamId: string) => void
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)

  const canDelete = Boolean(team.isOwner)

  const teamName = team.name || t('this workspace')

  // Failures surface through the global toast (never inline under the button),
  // so we catch here rather than letting the dialog render the error itself.
  async function confirmAction() {
    try {
      if (canDelete) {
        await api.atlasDeleteTeam(team.id)
        toast.success(t('Workspace deleted'))
      } else {
        await api.atlasLeaveTeam(team.id)
        toast.success(t('Left workspace'))
      }
      onTeamRemoved(team.id)
    } catch (err) {
      setConfirmOpen(false)
      toast.apiError(
        canDelete ? t('Could not delete workspace') : t('Could not leave workspace'),
        err,
      )
    }
  }

  return (
    <SettingsGroup title={t('Danger zone')}>
      <SettingsRow
        label={canDelete ? t('Delete workspace') : t('Leave workspace')}
        description={
          canDelete
            ? t('Deletes this workspace for every member.')
            : t("You'll lose access until someone invites you back.")
        }
      >
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="h-8 flex-shrink-0 rounded-lg px-2.5 text-[13px] font-medium text-error transition-colors hover:bg-error/10"
        >
          {canDelete ? t('Delete workspace') : t('Leave workspace')}
        </button>
      </SettingsRow>

      <AppAlertDialog
        open={confirmOpen}
        destructive
        title={canDelete ? t('Delete workspace') : t('Leave workspace')}
        description={
          canDelete
            ? t('Delete {name}? Every member will lose access to the workspace.', {
                name: teamName,
              })
            : t(
                "Leave {name}? You'll lose access to this workspace until someone invites you back. Computers you share here stop being shared, so teammates' chats on them stop working, and the computers you added from Ngertiin here go to the team owner.",
                { name: teamName },
              )
        }
        confirmLabel={canDelete ? t('Delete workspace') : t('Leave workspace')}
        onConfirm={confirmAction}
        onClose={() => setConfirmOpen(false)}
      />
    </SettingsGroup>
  )
}
