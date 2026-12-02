import type {
  DatabaseConnection,
  GithubInstallation,
  GitlabBindingNamespaces,
  GrafanaInstance,
} from '../../types'
import type { AccountSet } from '../workspaceTabState'

import type { Item } from '../../components/sidebar/types'

export function computeRootIntegrations(_context: {
  teamId: string | undefined
  accounts: AccountSet | undefined
  databaseConnectionsByTeam: Record<string, DatabaseConnection[] | undefined>
  grafanaInstancesByTeam: Record<string, GrafanaInstance[] | undefined>
  githubInstallationsByTeam: Record<string, GithubInstallation[] | undefined>
  gitlabNamespacesByTeam: Record<string, GitlabBindingNamespaces[] | undefined>
}): Item[] {
  return []
}
