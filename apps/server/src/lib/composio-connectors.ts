import { ObjectId } from 'mongodb'
import { AppError } from '@/lib/errors'
import { composioAuthConfigId, composioRequest } from '@/lib/composio'
import { getTeamMembership } from '@/lib/identity'
import { encryptDatabaseCredential } from '@/lib/database-credentials'
import { verifyDirectMcp } from '@/lib/direct-mcp'
import type { DirectMcp } from '@/lib/direct-mcp'
import { composioEnabled, connections, composioIdentity } from './composio-accounts'
import type { Connection } from './composio-accounts'

import { required, composioCatalog } from './composio-catalog'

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

  for (const row of pending) if (await accountActive(row).catch(() => false)) await markActive(row)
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

  if (row.toolkit === 'composio')
    throw new AppError(
      403,
      'connector_unavailable',
      'Composio project administration is not a connector',
    )
  if (row.status !== 'active' || !(await accountActive(row)))
    throw new AppError(403, 'connector_inactive', 'Reconnect this connector')

  return row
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
    ...(input.auth === 'api_key' && input.apiKey
      ? { token: encryptDatabaseCredential(input.apiKey) }
      : {}),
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

export { connections, composioIdentity, composioEnabled } from './composio-accounts'
export type { Connection } from './composio-accounts'

export { composioCatalog } from './composio-catalog'
export type { Connector } from './composio-catalog'
export { composioToolCatalog, executeComposioConnection } from './composio-operations'
