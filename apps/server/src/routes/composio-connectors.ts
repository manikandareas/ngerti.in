import { Hono } from 'hono'
import { z } from 'zod'

import {
  composioCatalog,
  composioEnabled,
  listComposioConnections,
  publicConnection,
  startComposioConnector,
  refreshComposioConnector,
  removeComposioConnector,
  startCustomMcp,
} from '@/lib/composio-connectors'
import { zv } from '@/lib/validate'

import type { TeamAuthVariables } from '@/middleware/auth'

export const composioConnectorRoutes = new Hono<{ Variables: TeamAuthVariables }>()
composioConnectorRoutes.get('/catalog', async (c) => {
  if (!composioEnabled())
    return c.json({
      enabled: false,
      items: [],
      categories: [],
      total: 0,
      canManageTeam: c.get('teamRole') === 'ADMINISTRATOR',
      canConnect: c.get('teamRole') !== 'VIEWER',
    })
  const items = await composioCatalog()
  const q = (c.req.query('q') ?? '').trim().toLowerCase().slice(0, 200)
  const category = c.req.query('category')
  // Keep these toolkits on the same details page as personal OAuth, even across catalog pages.
  const featured =
    c.req.query('group') === 'apps'
      ? items.filter((item) =>
          ['github', 'linear', 'gmail', 'googledrive', 'googlecalendar'].includes(item.slug),
        )
      : []
  const matched = items.filter(
    (x) =>
      !featured.includes(x) &&
      (!category || x.categories.some((y) => y.id === category)) &&
      (!q ||
        q
          .split(/\s+/)
          .every((word) =>
            [x.name, x.slug, x.description, ...x.categories.map((y) => y.name)]
              .join(' ')
              .toLowerCase()
              .includes(word),
          )),
  )

  matched.sort(
    (a, b) =>
      Number(b.slug === q || b.name.toLowerCase() === q) -
        Number(a.slug === q || a.name.toLowerCase() === q) ||
      Number(b.managed || b.noAuth) - Number(a.managed || a.noAuth) ||
      a.name.localeCompare(b.name),
  )
  const categories = [
    ...new Map(items.flatMap((x) => x.categories.map((y) => [y.id, y] as const))).values(),
  ].sort((a, b) => a.name.localeCompare(b.name))
  const page = Math.max(0, Math.min(100, Math.floor(Number(c.req.query('page')) || 0)))

  return c.json({
    enabled: true,
    canManageTeam: c.get('teamRole') === 'ADMINISTRATOR',
    canConnect: c.get('teamRole') !== 'VIEWER',
    featured,
    items: matched.slice(page * 48, (page + 1) * 48),
    categories,
    total: matched.length,
  })
})
composioConnectorRoutes.get('/', async (c) =>
  c.json({
    canConnect: c.get('teamRole') !== 'VIEWER',
    canManageTeam: c.get('teamRole') === 'ADMINISTRATOR',
    connections: (await listComposioConnections(c.get('teamId'), c.get('userId'))).map((row) => ({
      ...publicConnection(row),
      canManage:
        row.scope === 'team'
          ? c.get('teamRole') === 'ADMINISTRATOR'
          : c.get('teamRole') !== 'VIEWER',
    })),
  }),
)
composioConnectorRoutes.post(
  '/',
  zv(
    'json',
    z.object({ toolkit: z.string().min(1).max(200), scope: z.enum(['personal', 'team']) }).strict(),
  ),
  async (c) => {
    const body = c.req.valid('json')

    return c.json(
      await startComposioConnector(c.get('teamId'), c.get('userId'), body.scope, body.toolkit),
      201,
    )
  },
)
composioConnectorRoutes.post('/:id/refresh', async (c) =>
  c.json(await refreshComposioConnector(c.get('teamId'), c.get('userId'), c.req.param('id'))),
)
composioConnectorRoutes.delete('/:id', async (c) => {
  await removeComposioConnector(c.get('teamId'), c.get('userId'), c.req.param('id'))

  return c.body(null, 204)
})

const publicHttpsUrl = z
  .string()
  .url()
  .max(2048)
  .refine((value) => {
    const url = new URL(value)

    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
  }, 'Use a public HTTPS URL without credentials')

composioConnectorRoutes.post(
  '/custom',
  zv(
    'json',
    z
      .object({
        name: z.string().trim().min(1).max(100),
        url: publicHttpsUrl,
        scope: z.enum(['personal', 'team']),
        auth: z.enum(['none', 'api_key']),
        apiKey: z.string().min(1).max(4096).optional(),
      })
      .strict()
      .refine(
        (body) => (body.auth === 'none' ? body.apiKey === undefined : Boolean(body.apiKey)),
        'A bearer API key is required for API key authentication',
      ),
  ),
  async (c) =>
    c.json(await startCustomMcp(c.get('teamId'), c.get('userId'), c.req.valid('json')), 201),
)
