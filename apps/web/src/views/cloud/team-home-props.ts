import type { ConnectorDetailRef, NavigationSnapshot } from '../../lib/appRoutes'
import type { AtlasTeam, InstaboxAccount } from '../../types'

export type MarketplacePage = NonNullable<NavigationSnapshot['marketplace']>
export type TeamHomeViewProps = {
  team: AtlasTeam
  teamId: string
  currentUserId: string
  page: MarketplacePage
  parentSection?: MarketplacePage['section']
  back: () => void
  navigate: (page: MarketplacePage, filter?: string, replace?: boolean) => void
  filter: string
  refreshKey: number
  onOpenBot: (id: string) => void
  onChat: (prompt: string, options?: { send?: boolean }) => void
  instaboxAccounts: InstaboxAccount[]
  onOpenConnectorInfo: (detail: ConnectorDetailRef) => void
  onChanged: () => void
}
