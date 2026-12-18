import type { ConnectorDetailRef } from '../../lib/appRoutes'
import type { AtlasTeam, GithubInstallation, InstaboxAccount, LinearWorkspace } from '../../types'

export type TeamHomeViewProps = {
  team: AtlasTeam
  teamId: string
  initialApp?: string
  instaboxAccounts: InstaboxAccount[]
  githubInstallations: GithubInstallation[]
  linearWorkspaces: LinearWorkspace[]
  onOpenSettingsSection: (section: string) => void
  onOpenConnectorInfo: (detail: ConnectorDetailRef) => void
  onChanged: () => void
}
