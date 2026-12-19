import { Loader2 } from 'lucide-react'

import { InvitationList } from '../../../components/InvitationList'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import type { DiscoverableTeam, TeamInvitation } from '../../../types'

export function PanelComposer({
  invitations,
  discoverableTeams,
  joinedTeamIds,
  actingInvitationId,
  joiningTeamId,
  selectedInvitationIds,
  selectedTeamIds,
  committing,
  onToggleInvitation,
  onToggleTeam,
  joinedTeams,
  onContinueJoined,
  onShowCreateWorkspace,
}: {
  invitations: TeamInvitation[]
  discoverableTeams: DiscoverableTeam[]
  joinedTeamIds: Set<string>
  actingInvitationId: string | null
  joiningTeamId: string | null
  selectedInvitationIds: ReadonlySet<string>
  selectedTeamIds: ReadonlySet<string>
  committing: boolean
  onToggleInvitation: (invitation: TeamInvitation) => void
  onToggleTeam: (team: DiscoverableTeam) => void
  joinedTeams: { id: string; name: string }[]
  onContinueJoined: () => void
  /** Absent when this server allows no new workspace. */
  onShowCreateWorkspace?: () => void
}) {
  const selectedCount = selectedInvitationIds.size + selectedTeamIds.size

  return (
    <div className="titlebar-no-drag">
      <div className="onb-invites space-y-2">
        <InvitationList
          invitations={invitations}
          discoverableTeams={discoverableTeams}
          joinedTeamIds={joinedTeamIds}
          actingInvitationId={actingInvitationId}
          joiningTeamId={joiningTeamId}
          selection={{
            invitationIds: selectedInvitationIds,
            teamIds: selectedTeamIds,
            committing,
            onToggleInvitation,
            onToggleTeam,
          }}
        />
      </div>
      <div className="mt-5 flex flex-wrap-reverse items-center justify-end gap-2">
        {onShowCreateWorkspace && (
          <Button
            variant="ghost"
            disabled={committing}
            onClick={onShowCreateWorkspace}
            className="mr-auto"
          >
            {t('Create a new workspace instead')}
          </Button>
        )}
        <Button
          onClick={onContinueJoined}
          disabled={committing || (selectedCount === 0 && joinedTeams.length === 0)}
        >
          {committing && <Loader2 className="size-4 animate-spin" />}
          {t('Continue')}
        </Button>
      </div>
    </div>
  )
}
