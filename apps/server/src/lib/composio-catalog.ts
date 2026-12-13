import { AppError } from '@/lib/errors'
import { composioRequest } from '@/lib/composio'
import { composioEnabled } from './composio-accounts'

type Category = { id: string; name: string }
type Toolkit = {
  slug: string
  name: string
  no_auth?: boolean
  auth_schemes?: string[]
  composio_managed_auth_schemes?: string[]
  meta?: { description?: string; logo?: string; categories?: Category[]; tools_count?: number }
}
export type Connector = {
  id: string
  slug: string
  name: string
  description: string
  logo: string
  categories: Category[]
  toolsCount: number
  managed: boolean
  noAuth: boolean
  authSchemes: string[]
}
export function required() {
  if (!composioEnabled())
    throw new AppError(503, 'composio_not_configured', 'Composio is not configured')
}
function catalogLogo(value?: string) {
  try {
    const url = new URL(value ?? '')

    return url.protocol === 'https:' && url.hostname === 'logos.composio.dev' ? url.href : ''
  } catch {
    return ''
  }
}
const normalize = (t: Toolkit): Connector => ({
  id: t.slug,
  slug: t.slug,
  name: t.name,
  description: t.meta?.description ?? '',
  logo: catalogLogo(t.meta?.logo),
  categories: t.meta?.categories ?? [],
  toolsCount: t.meta?.tools_count ?? 0,
  managed: !!t.composio_managed_auth_schemes?.length,
  noAuth: t.no_auth === true,
  authSchemes: t.auth_schemes ?? [],
})
let catalog: { expires: number; rows: Promise<Connector[]> } | undefined

export async function composioCatalog() {
  required()
  if (!catalog || catalog.expires <= Date.now()) {
    const rows = (async () => {
      const items: Connector[] = []
      let cursor: string | undefined
      let scanned = 0

      do {
        const params = new URLSearchParams({
          limit: '500',
          type: 'native',
          sort_by: 'alphabetically',
        })

        if (cursor) params.set('cursor', cursor)
        const page = await composioRequest<{ items: Toolkit[]; next_cursor?: string }>(
          'GET',
          '/toolkits?' + params.toString(),
        )

        // Only publish connectors that need no provider-side configuration.
        items.push(
          ...page.items
            .filter((toolkit) => toolkit.slug !== 'composio')
            .map(normalize)
            .filter((toolkit) => toolkit.managed || toolkit.noAuth),
        )
        scanned += page.items.length
        cursor = page.next_cursor
      } while (cursor && scanned < 5000)

      return items
    })()

    catalog = { expires: Date.now() + 5 * 60_000, rows }
    rows.catch(() => {
      if (catalog?.rows === rows) catalog = undefined
    })
  }

  return catalog.rows
}
