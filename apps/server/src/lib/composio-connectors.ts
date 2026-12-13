import { ObjectId } from 'mongodb'
import { config } from '@/config'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { composioAuthConfigId, composioRequest } from '@/lib/composio'
import { getTeamMembership } from '@/lib/identity'
import { encryptDatabaseCredential } from '@/lib/database-credentials'
import { directMcpTools, executeDirectMcp, verifyDirectMcp } from '@/lib/direct-mcp'
import type { DirectMcp } from '@/lib/direct-mcp'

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
export type Connection = {
  _id: ObjectId
  teamId: string
  userId: string
  scope: 'personal' | 'team'
  toolkit: string
  label: string
  logo: string
  accountId: string
  authConfigId: string
  status: 'pending' | 'active'
  custom?: boolean
  directMcp?: DirectMcp
  /** Gmail: the Composio trigger instance that reports new mail for proactive Bots. */
  mailTriggerId?: string
  createdAt: Date
}
export const connections = () => db().collection<Connection>('composio_connections')
export const composioIdentity = (teamId: string, userId: string) => `${teamId}:${userId}`
export function composioEnabled() {
  return Boolean(config.byos.composio.apiKey)
}
function required() {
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
export const publicConnection = (row: Connection) => ({
  id: row._id.toHexString(),
  toolkit: row.toolkit,
  label: row.label,
  logo: row.logo,
  scope: row.scope,
  status: row.status,
  custom: row.custom === true,
  direct: Boolean(row.directMcp),
})
// Composio's Connect Link has no callback here, so a new connection is checked when it is listed.
const SETTLE_PENDING_MS = 60 * 60_000

/** The member's own connections still awaiting sign-in become active once Composio says so. */
async function settlePending(teamId: string, userId: string) {
  if (!composioEnabled()) return
  const pending = await connections()
    .find({
      teamId,
      userId,
      status: 'pending',
      accountId: { $ne: '' },
      directMcp: { $exists: false },
      createdAt: { $gt: new Date(Date.now() - SETTLE_PENDING_MS) },
    })
    .toArray()

  for (const row of pending)
    if (await accountActive(row).catch(() => false)) await markActive(row)
}
async function markActive(row: Connection) {
  await connections().updateOne({ _id: row._id }, { $set: { status: 'active' } })
  if (row.toolkit === 'gmail' && row.accountId)
    void import('@/lib/proactive-mail').then((mail) => mail.ensureMailTriggerFor(row.accountId))
}
export async function listComposioConnections(teamId: string, userId: string, activeOnly = false) {
  if (!(await getTeamMembership(userId, teamId))) return []
  await settlePending(teamId, userId)

  return connections()
    .find({
      teamId,
      $or: [{ scope: 'team', status: 'active' }, { userId }],
      ...(activeOnly ? { status: 'active' } : {}),
      ...(!composioEnabled() ? { directMcp: { $exists: true } } : {}),
    })
    .toArray()
}
async function ownOrTeam(teamId: string, userId: string, id: string, change = false) {
  if (!ObjectId.isValid(id)) throw new AppError(404, 'not_found', 'Connection not found')
  const membership = await getTeamMembership(userId, teamId)
  const row = await connections().findOne({ _id: new ObjectId(id), teamId })
  const admin = membership?.role === 'ADMINISTRATOR'

  if (
    !membership ||
    !row ||
    !(row.scope === 'personal'
      ? row.userId === userId && (!change || membership.role !== 'VIEWER')
      : change
        ? admin
        : row.status === 'active')
  )
    throw new AppError(404, 'not_found', 'Connection not found')

  return row
}

export async function startComposioConnector(
  teamId: string,
  userId: string,
  scope: Connection['scope'],
  slug: string,
) {
  required()
  const membership = await getTeamMembership(userId, teamId)

  if (
    !membership ||
    membership.role === 'VIEWER' ||
    (scope === 'team' && membership.role !== 'ADMINISTRATOR')
  )
    throw new AppError(403, 'forbidden', 'Only a team administrator may add a Team connection')
  const toolkit = (await composioCatalog()).find((x) => x.slug === slug)

  if (!toolkit) throw new AppError(404, 'not_found', 'Toolkit not found')
  const row: Connection = {
    _id: new ObjectId(),
    teamId,
    userId,
    scope,
    toolkit: slug,
    label: toolkit.name,
    logo: toolkit.logo,
    accountId: '',
    authConfigId: '',
    status: 'pending',
    createdAt: new Date(),
  }

  if (toolkit.noAuth) {
    row.status = 'active'
    await connections().insertOne(row)

    return { connection: publicConnection(row) }
  }
  row.authConfigId = await composioAuthConfigId(toolkit.slug)
  const link = await composioRequest<{ redirect_url: string; connected_account_id: string }>(
    'POST',
    '/connected_accounts/link',
    {
      auth_config_id: row.authConfigId,
      user_id: composioIdentity(teamId, userId),
      allow_multiple: true,
    },
  )
  const url = new URL(link.redirect_url)

  if (url.protocol !== 'https:' || url.hostname !== 'connect.composio.dev')
    throw new AppError(502, 'composio_request_failed', 'Unexpected connection URL')
  row.accountId = link.connected_account_id
  await connections().insertOne(row)

  return { connection: publicConnection(row), authorizeUrl: url.href }
}
async function accountActive(row: Connection) {
  if (!row.accountId) return row.status === 'active'
  const account = await composioRequest<{
    status?: string
    is_disabled?: boolean
    user_id?: string
    toolkit?: { slug: string }
    auth_config?: { id: string }
  }>('GET', '/connected_accounts/' + encodeURIComponent(row.accountId))

  return (
    account.status === 'ACTIVE' &&
    !account.is_disabled &&
    account.user_id === composioIdentity(row.teamId, row.userId) &&
    account.toolkit?.slug.toLowerCase() === row.toolkit.toLowerCase() &&
    (row.custom || account.auth_config?.id === row.authConfigId)
  )
}
export async function refreshComposioConnector(teamId: string, userId: string, id: string) {
  const row = await ownOrTeam(teamId, userId, id, true)

  if (row.directMcp) {
    await verifyDirectMcp(row.directMcp)
    row.status = 'active'
  } else row.status = (await accountActive(row)) ? 'active' : 'pending'
  if (row.status === 'active') await markActive(row)
  else await connections().updateOne({ _id: row._id }, { $set: { status: row.status } })

  return publicConnection(row)
}
export async function removeComposioConnector(teamId: string, userId: string, id: string) {
  const row = await ownOrTeam(teamId, userId, id, true)

  if (row.scope === 'team') {
    const role = (await getTeamMembership(userId, teamId))?.role

    if (!role || role !== 'ADMINISTRATOR')
      throw new AppError(403, 'forbidden', 'Only team administrators may remove Team connections')
  }
  if (row.directMcp) {
    await connections().deleteOne({ _id: row._id })

    return
  }
  if (row.custom)
    await composioRequest('DELETE', '/custom/toolkits/' + encodeURIComponent(row.toolkit))
  else if (row.accountId) {
    // Lazy: proactive-mail imports this module.
    await (await import('@/lib/proactive-mail')).removeMailTrigger(row.mailTriggerId)
    await composioRequest(
      'DELETE',
      '/connected_accounts/' + encodeURIComponent(row.accountId),
    ).catch((e) => {
      if (
        !(e instanceof AppError) ||
        (e.details as { upstreamStatus?: number } | undefined)?.upstreamStatus !== 404
      )
        throw e
    })
  }
  await connections().deleteOne({ _id: row._id })
}
export async function selectedComposioConnection(
  teamId: string,
  userId: string,
  id: string,
  selected: string[],
) {
  if (!selected.includes(id))
    throw new AppError(
      403,
      'connector_not_selected',
      'Select this connection in the conversation first',
    )
  const row = await ownOrTeam(teamId, userId, id)

  if (row.toolkit === 'composio') throw new AppError(403, 'connector_unavailable', 'Composio project administration is not a connector')
  if (row.status !== 'active' || !(await accountActive(row)))
    throw new AppError(403, 'connector_inactive', 'Reconnect this connector')

  return row
}
export async function composioToolCatalog(row: Connection, query: string) {
  if (row.directMcp) return directMcpTools(row.directMcp, query)
  const toolkit = row.toolkit
  const params = new URLSearchParams({
    toolkit_slug: toolkit,
    query,
    limit: '25',
    include_deprecated: 'false',
    user_id: composioIdentity(row.teamId, row.userId),
  })
  const res = await composioRequest<{
    items: {
      slug: string
      name: string
      description: string
      input_parameters: unknown
      toolkit: { slug: string }
    }[]
  }>('GET', '/tools?' + params.toString())

  return res.items
    .filter((x) => x.toolkit.slug.toLowerCase() === toolkit.toLowerCase())
    .map(({ slug, name, description, input_parameters }) => ({
      slug,
      name,
      description,
      input_parameters,
    }))
}
export async function executeComposioConnection(
  row: Connection,
  tool: string,
  args: Record<string, unknown>,
) {
  if (row.directMcp) return executeDirectMcp(row.directMcp, tool, args)
  if (!/^[A-Za-z0-9_]+$/.test(tool)) throw new AppError(400, 'invalid_tool', 'Invalid tool slug')
  const detail = await composioRequest<{ items: { slug: string; toolkit: { slug: string } }[] }>(
    'GET',
    '/tools?' +
      new URLSearchParams({ tool_slugs: tool, user_id: composioIdentity(row.teamId, row.userId) }).toString(),
  )

  if (
    !detail.items.some(
      (item) => item.slug === tool && item.toolkit.slug.toLowerCase() === row.toolkit.toLowerCase(),
    )
  )
    throw new AppError(403, 'connector_tool_mismatch', 'Tool is not from the selected connector')
  const session = await composioRequest<{ session_id: string }>('POST', '/tool_router/session', {
    user_id: composioIdentity(row.teamId, row.userId),
    toolkits: { enable: [row.toolkit] },
    tools: { [row.toolkit]: { enable: [tool] } },
    instant: false,
    manage_connections: { enable: false },
    workbench: { enable: false },
    proxy_execute: { enable: false },
    ...(row.accountId ? { connected_accounts: { [row.toolkit]: [row.accountId] } } : {}),
  })

  try {
    return await composioRequest(
      'POST',
      '/tool_router/session/' + encodeURIComponent(session.session_id) + '/execute',
      {
        tool_slug: tool,
        arguments: args,
        // The session already pins one account. Explicit account selection requires a multi-account project.
      },
    )
  } finally {
    await composioRequest(
      'DELETE',
      '/tool_router/session/' + encodeURIComponent(session.session_id),
    ).catch(() => {})
  }
}

export async function startCustomMcp(
  teamId: string,
  userId: string,
  input: {
    scope: Connection['scope']
    name: string
    url: string
    auth: 'none' | 'api_key'
    apiKey?: string
  },
) {
  const membership = await getTeamMembership(userId, teamId)

  if (
    !membership ||
    membership.role === 'VIEWER' ||
    (input.scope === 'team' && membership.role !== 'ADMINISTRATOR')
  )
    throw new AppError(403, 'forbidden', 'Only a team administrator may add a Team connection')
  const id = new ObjectId()
  const directMcp: DirectMcp = {
    url: input.url,
    ...(input.auth === 'api_key' && input.apiKey ? { token: encryptDatabaseCredential(input.apiKey) } : {}),
  }

  await verifyDirectMcp(directMcp)
  const row: Connection = {
    _id: id,
    teamId,
    userId,
    scope: input.scope,
    toolkit: 'custom_mcp_' + id.toHexString(),
    label: input.name,
    logo: '',
    accountId: '',
    authConfigId: '',
    status: 'active',
    custom: true,
    directMcp,
    createdAt: new Date(),
  }

  await connections().insertOne(row)

  return { connection: publicConnection(row) }
}
