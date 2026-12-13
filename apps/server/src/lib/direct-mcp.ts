import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { AppError } from '@/lib/errors'
import { decryptDatabaseCredential } from '@/lib/database-credentials'
import { isBlockedAddress, pinnedRequest, resolvePublicTarget } from '@/lib/net/safe-outbound'
import type { EncryptedEnvelope } from '@/models'

export type DirectMcp = { url: string; token?: EncryptedEnvelope }
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_TOOLS = 500

// Keep the transport on the configured public HTTPS endpoint, with the same
// outbound destination checks as other user-configured services.
function boundedFetch(endpoint: URL) {
  return async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input)

    if (url.protocol !== 'https:' || url.origin !== endpoint.origin || url.pathname !== endpoint.pathname ||
        url.username || url.password || url.hash || url.search || (url.port && url.port !== '443'))
      throw new AppError(400, 'mcp_endpoint_invalid', 'Use a public HTTPS MCP endpoint without redirects')
    const target = await resolvePublicTarget(url.href)

    if (isBlockedAddress(target.address))
      throw new AppError(400, 'mcp_endpoint_invalid', 'Private network MCP endpoints are not supported')
    if (init.body != null && typeof init.body !== 'string' && !(init.body instanceof Uint8Array))
      throw new AppError(400, 'mcp_request_invalid', 'Unsupported MCP request body')
    const headers = new Headers(init.headers)

    headers.set('accept-encoding', 'identity')
    const timeout = AbortSignal.timeout(30_000)
    const response = await pinnedRequest({
      url,
      method: init.method ?? 'GET',
      headers,
      body: init.body ?? undefined,
      signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
      target,
    })

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      throw new AppError(400, 'mcp_endpoint_redirect', 'Use the final public HTTPS MCP endpoint')
    }
    if (!response.body) return response
    let bytes = 0

    return new Response(response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength
        if (bytes > MAX_RESPONSE_BYTES) controller.error(new Error('MCP response exceeds the size limit'))
        else controller.enqueue(chunk)
      },
    })), { status: response.status, headers: response.headers })
  }
}

async function withClient<T>(connection: DirectMcp, run: (client: Client) => Promise<T>): Promise<T> {
  const endpoint = new URL(connection.url)
  const token = connection.token ? decryptDatabaseCredential(connection.token) : undefined
  const transport = new StreamableHTTPClientTransport(endpoint, {
    fetch: boundedFetch(endpoint),
    requestInit: token ? { headers: { authorization: 'Bearer ' + token } } : undefined,
  })
  const client = new Client({ name: 'Ngertiin', version: '1.0.0' })

  try {
    await client.connect(transport, { timeout: 20_000 })

    return await run(client)
  } catch (error) {
    if (error instanceof AppError) throw error
    // Never surface raw remote errors containing credentials or response data.
    throw new AppError(502, 'mcp_request_failed', 'Could not communicate with the MCP server. Check the endpoint and authentication.')
  } finally {
    await transport.terminateSession().catch(() => {})
    await client.close().catch(() => {})
  }
}

async function listTools(client: Client) {
  const tools: Awaited<ReturnType<Client['listTools']>>['tools'] = []
  let cursor: string | undefined
  let pages = 0

  do {
    const page = await client.listTools(cursor ? { cursor } : {}, { timeout: 20_000 })

    tools.push(...page.tools)
    cursor = page.nextCursor
    pages++
    if (tools.length > MAX_TOOLS || (cursor && (pages >= 20 || tools.length >= MAX_TOOLS))) throw new AppError(422, 'mcp_tool_limit', 'MCP server exposes too many tools')
  } while (cursor && tools.length < MAX_TOOLS)

  return tools
}

export async function verifyDirectMcp(connection: DirectMcp) {
  return withClient(connection, async (client) => {
    const tools = await listTools(client)

    if (!tools.length) throw new AppError(422, 'mcp_no_tools', 'The MCP server provides no tools')

    return tools.length
  })
}

export async function directMcpTools(connection: DirectMcp, query: string) {
  return withClient(connection, async (client) => {
    const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    const tools = await listTools(client)
    const score = (tool: (typeof tools)[number]) => terms.filter(term =>
      (tool.name + ' ' + (tool.description ?? '')).toLowerCase().includes(term),
    ).length

    return tools.toSorted((a,b) => score(b) - score(a)).slice(0,25).map((tool) => ({
      slug: tool.name,
      name: tool.title ?? tool.name,
      description: tool.description ?? '',
      input_parameters: tool.inputSchema,
    }))
  })
}

export async function executeDirectMcp(connection: DirectMcp, name: string, args: Record<string, unknown>) {
  return withClient(connection, async (client) => {
    if (!(await listTools(client)).some(tool => tool.name === name))
      throw new AppError(403, 'connector_tool_mismatch', 'Tool is not from the selected MCP server')

    return client.callTool({name, arguments: args}, undefined, {timeout: 25_000})
  })
}
