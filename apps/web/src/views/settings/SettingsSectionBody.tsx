import { GeneralSection } from './GeneralSection'
import { InstructionsSection } from './InstructionsSection'
import { LocalSetupSection } from './LocalSetupSection'
import { PersonalCredentialsSection } from './PersonalCredentialsSection'
import { CodePreferencesSection } from './CodePreferencesSection'
import { AppearanceSection } from './personalSections'
import { PrivacySection } from './PrivacySection'
import { ProfileSection } from './ProfileSection'
import { SecuritySection } from './SecuritySection'
import { ThisComputerCard } from './ThisComputerCard'
import { UpdatesSection } from './UpdatesSection'

import type { AtlasTeam, UserInfo } from '../../types'
import type { ReactNode } from 'react'

type SectionProps = {
  team: AtlasTeam | undefined
  user: UserInfo
  onUserUpdated: (user: UserInfo) => void
  onTeamUpdated: (team: AtlasTeam) => void
  onTeamRemoved: (teamId: string) => void
  onSignOut: () => void
  onOpenConversation?: (sessionId: string) => void
  onOpenSection?: (section: string) => void
}

const SECTIONS: Partial<Record<string, (props: SectionProps) => ReactNode>> = {
  'workspace.general': ({ team, user, onTeamUpdated, onTeamRemoved }) => (
    <GeneralSection
      team={team}
      userEmail={user.email}
      onTeamUpdated={onTeamUpdated}
      onTeamRemoved={onTeamRemoved}
    />
  ),
  'workspace.instructions': ({ team }) => <InstructionsSection team={team} scope="team" />,
  'preferences.instructions': ({ team }) => <InstructionsSection team={team} scope="personal" />,
  'preferences.localSetup': ({ team }) => <LocalSetupSection team={team} />,
  'account.profile': ({ user, onSignOut, onUserUpdated }) => (
    <ProfileSection user={user} onSignOut={onSignOut} onUserUpdated={onUserUpdated} />
  ),
  'account.personalCredentials': ({ team, onOpenSection }) => (
    <PersonalCredentialsSection team={team} onOpenSection={onOpenSection} />
  ),
  'account.security': ({ onSignOut }) => <SecuritySection onSignOut={onSignOut} />,
  'preferences.code': ({ team }) => <CodePreferencesSection teamId={team?.id} />,
  'device.appearance': () => <AppearanceSection />,
  'device.updates': () => <UpdatesSection />,
  'device.privacy': () => <PrivacySection />,
  'device.localRuntime': ({ team, onOpenConversation }) => (
    <ThisComputerCard teamId={team?.id} onOpenConversation={onOpenConversation} defaultExpanded />
  ),
  'device.localExec': ({ team, onOpenConversation }) => (
    <ThisComputerCard teamId={team?.id} onOpenConversation={onOpenConversation} defaultExpanded />
  ),
}

export function SettingsSectionBody({ section, ...props }: SectionProps & { section: string }) {
  return SECTIONS[section]?.(props) ?? null
}
