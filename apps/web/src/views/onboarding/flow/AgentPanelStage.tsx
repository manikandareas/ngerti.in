import { useEffect, useRef } from 'react'

import { t } from '../../../i18n'
import { Heading, Panorama } from '../Artwork'

import { NameYourPlace } from './NameYourPlace'
import { PanelComposer } from './PanelComposer'
import { deriveFirstName } from './shared'

import type { ChatStep } from './shared'
import type { DiscoverableTeam, TeamInvitation, UserInfo } from '../../../types'

// Choose existing teams or name the new workspace without leaving onboarding.
export function AgentPanelStage({
  chatStep,
  user,
  workspaceName,
  onWorkspaceNameChange,
  creating,
  onCreate,
  invitations,
  actingInvitationId,
  discoverableTeams,
  joiningTeamId,
  selectedInvitationIds,
  selectedTeamIds,
  committing,
  onToggleInvitation,
  onToggleTeam,
  workspaceMode,
  onShowCreateWorkspace,
  joinedTeams,
  onContinueJoined,
}: {
  chatStep: ChatStep
  user: UserInfo
  workspaceName: string
  onWorkspaceNameChange: (v: string) => void
  creating: boolean
  onCreate: () => void
  invitations: TeamInvitation[]
  actingInvitationId: string | null
  discoverableTeams: DiscoverableTeam[]
  joiningTeamId: string | null
  selectedInvitationIds: ReadonlySet<string>
  selectedTeamIds: ReadonlySet<string>
  committing: boolean
  onToggleInvitation: (invitation: TeamInvitation) => void
  onToggleTeam: (team: DiscoverableTeam) => void
  workspaceMode: 'pick' | 'create'
  /** Absent when this server allows no new workspace. */
  onShowCreateWorkspace?: () => void
  joinedTeams: { id: string; name: string }[]
  onContinueJoined: () => void
}) {
  const composerActive = chatStep === 'workspace'
  const canCreate = composerActive && workspaceName.trim().length > 0 && !creating
  const joinedTeamIds = new Set(joinedTeams.map((team) => team.id))

  // Focus the input whenever the create screen shows (the pick screen has no
  // text input, and leaving it for create should land the caret in the box).
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (composerActive && workspaceMode === 'create') inputRef.current?.select()
  }, [composerActive, workspaceMode])

  return (
    <aside className="relative flex h-full w-full flex-col overflow-hidden sidebar-surface">
      {/* Clearance for the macOS traffic lights. */}
      <div className="h-[76px] shrink-0" aria-hidden />
      <div className="titlebar-no-drag flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-5 sm:px-8 scrollbar-thin">
        <div className="my-auto w-full max-w-[560px] shrink-0">
          {workspaceMode === 'create' || !composerActive ? (
            <NameYourPlace
              firstName={deriveFirstName(user)}
              inputRef={inputRef}
              name={workspaceName}
              onNameChange={onWorkspaceNameChange}
              onCreate={onCreate}
              canCreate={canCreate}
              creating={!composerActive || creating}
            />
          ) : (
            <>
              <Panorama scene="invite" />
              <div className="my-5">
                <Heading
                  title={t('Hi {name}. Choose your teams.', {
                    name: deriveFirstName(user) || t('there'),
                  })}
                />
                <p className="mt-2 text-[14.5px] leading-relaxed text-secondary [overflow-wrap:anywhere]">
                  {t('Select one or more workspaces to join with {email}.', { email: user.email })}
                </p>
              </div>
              <PanelComposer
                invitations={invitations}
                discoverableTeams={discoverableTeams}
                joinedTeamIds={joinedTeamIds}
                actingInvitationId={actingInvitationId}
                joiningTeamId={joiningTeamId}
                selectedInvitationIds={selectedInvitationIds}
                selectedTeamIds={selectedTeamIds}
                committing={committing}
                onToggleInvitation={onToggleInvitation}
                onToggleTeam={onToggleTeam}
                joinedTeams={joinedTeams}
                onContinueJoined={onContinueJoined}
                onShowCreateWorkspace={onShowCreateWorkspace}
              />
            </>
          )}
        </div>
      </div>
      <div className="h-12 shrink-0" aria-hidden />
    </aside>
  )
}
