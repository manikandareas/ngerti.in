import { AppError } from '@/lib/errors'
import { composioRequest } from '@/lib/composio'
import { directMcpTools, executeDirectMcp } from '@/lib/direct-mcp'
import { composioIdentity } from './composio-accounts'
import type { Connection } from './composio-accounts'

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
  if (!/^\w+$/.test(tool)) throw new AppError(400, 'invalid_tool', 'Invalid tool slug')
  const detail = await composioRequest<{ items: { slug: string; toolkit: { slug: string } }[] }>(
    'GET',
    '/tools?' +
      new URLSearchParams({
        tool_slugs: tool,
        user_id: composioIdentity(row.teamId, row.userId),
      }).toString(),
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
