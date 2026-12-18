import { GeneralSection } from './GeneralSection'
import { InstructionsSection } from './InstructionsSection'
import { LocalSetupSection } from './LocalSetupSection'
import { PersonalCredentialsSection } from './PersonalCredentialsSection'
import { CodePreferencesSection } from './CodePreferencesSection'
import { AppearanceSection } from './personalSections'
import { KeyboardSettings } from './CodeKeyboardSettings'
import { ProfileSection } from './ProfileSection'
import { SecuritySection } from './SecuritySection'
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
  onOpenSection?: (section: string, row?: string) => void
}

const SECTIONS: Partial<Record<string, (props: SectionProps) => ReactNode>> = {
  'workspace.general': ({ team, user, onTeamUpdated, onTeamRemoved, onOpenSection }) => (
    <GeneralSection
      team={team}
      userEmail={user.email}
      onAudit={() => onOpenSection?.('workspace.audit')}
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
  'preferences.code': () => <CodePreferencesSection />,
  'device.appearance': () => <AppearanceSection />,
  'device.updates': () => <UpdatesSection />,
  'preferences.keyboard': () => <KeyboardSettings />,
}

export function SettingsSectionBody({ section, ...props }: SectionProps & { section: string }) {
  return SECTIONS[section]?.(props) ?? null
}
