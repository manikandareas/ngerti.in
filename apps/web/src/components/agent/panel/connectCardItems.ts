import { CATALOG } from '../../../views/addIntegrationCatalog'
import { featuredApps } from '../../../views/cloud/marketplace'

// Name and one-line blurb per connector, from the Add connector catalog.
export const CONNECT_ITEMS = new Map<string, { name: string; description: string }>(
  CATALOG.flatMap((category) => category.items).map((item) => [item.key, item]),
)

for (const app of featuredApps) {
  CONNECT_ITEMS.set(app.provider, { name: app.name, description: app.summary })
}
