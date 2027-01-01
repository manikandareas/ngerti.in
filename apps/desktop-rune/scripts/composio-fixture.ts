// Preload only on the disposable API. Real workspace routes, storage and session checks
// run unchanged. This process has no Composio project credential.
if (
  !process.send ||
  process.env.NGERTIIN_COMPOSIO_API_KEY !== 'synthetic-composio' ||
  process.env.NGERTIIN_TEST_TUNNEL !== '1' ||
  process.env.MONGODB_DB !== 'desktop_candidate' ||
  process.env.NGERTIIN_BIND_HOST !== '127.0.0.1'
)
  throw Error('The Composio fixture requires an isolated API')

const original = globalThis.fetch
let identity: string | null = null
let checks = 0
let routed = false
let deliveries = 0
const tool = 'SLACK_SEND_MESSAGE'
const sample = { channel: 'local-test-room', text: 'Offline delivery' }
globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.hostname !== 'backend.composio.dev') return original(input, init)
  const request = new Request(input, init)
  if (request.headers.get('x-api-key') !== 'synthetic-composio')
    return new Response(null, { status: 403 })
  const path = url.pathname.replace(/^\/api\/v3\.1\//, '')
  switch (request.method + ' ' + path) {
    case 'GET toolkits':
      return Response.json({
        items: [
          { slug: 'reference', name: 'Reference', no_auth: true },
          {
            slug: 'slack',
            name: 'Slack',
            composio_managed_auth_schemes: ['OAUTH2'],
            meta: { categories: [{ id: 'messaging', name: 'Messaging' }] },
          },
        ],
      })
    case 'GET auth_configs':
      return Response.json({ items: [{ id: 'ac_test' }] })
    case 'POST connected_accounts/link': {
      const body = await request.json()
      if (identity || !body.allow_multiple || body.auth_config_id !== 'ac_test' || !body.user_id)
        return new Response(null, { status: 409 })
      identity = body.user_id
      return Response.json({
        redirect_url: 'https://connect.composio.dev/example',
        connected_account_id: 'ca_test',
      })
    }
    case 'GET connected_accounts/ca_test':
      if (identity)
        return Response.json({
          status: 'ACTIVE',
          // An upstream success for the wrong user must leave the grant pending.
          user_id: ++checks === 1 ? 'unrelated' : identity,
          toolkit: { slug: 'slack' },
          auth_config: { id: 'ac_test' },
        })
      break
    case 'GET tools':
      if (identity && url.searchParams.get('user_id') === identity)
        return Response.json({ items: [{ slug: tool, toolkit: { slug: 'slack' } }] })
      break
    case 'POST tool_router/session': {
      const body = await request.json()
      if (
        routed ||
        !identity ||
        body.user_id !== identity ||
        body.connected_accounts?.slack?.[0] !== 'ca_test' ||
        body.tools?.slack?.enable?.[0] !== tool ||
        body.manage_connections?.enable !== false
      )
        break
      routed = true
      return Response.json({ session_id: 'synthetic' })
    }
    case 'POST tool_router/session/synthetic/execute': {
      const body = await request.json()
      if (
        !routed ||
        body.tool_slug !== tool ||
        body.arguments?.channel !== sample.channel ||
        body.arguments?.text !== sample.text
      )
        break
      deliveries++
      return Response.json({ successful: true })
    }
    case 'DELETE tool_router/session/synthetic':
      routed = false
      return Response.json({})
    case 'DELETE connected_accounts/ca_test':
      identity = null
      return Response.json({})
  }
  return new Response(null, { status: 404 })
}, original)

// Only the isolated parent can invoke this handler. Resolve the Bot grant again via the
// production tool on both attempts. A revoked selection must fail before routing.
process.on('message', async (message: { step: string; sessionId: string; connection: string }) => {
  const { step, sessionId, connection } = message
  let probe = 'delivery'
  try {
    if (!identity || !['granted', 'revoked'].includes(step)) throw Error()
    const [teamId, userId] = identity.split(':')
    const module = '../../server/src/lib/claude-code-preview/preview-tools/composio.ts'
    const { composioTools } = await import(module)
    const tools = composioTools({ teamId, userId, sessionId, locale: 'en' })
    const input = { label: 'Local fixture', connection_id: connection }
    if (step === 'granted') {
      const options = await tools.connector_search_tools.execute({ ...input, query: 'send' })
      if (!options.some((item: { slug: string }) => item.slug === tool)) throw Error()
    }
    const result = await tools.connector_execute
      .execute({ ...input, tool, arguments: sample })
      .catch((e: { code?: string }) => ({ code: e.code }))
    const expected =
      step === 'granted' ? result.successful === true : result.code === 'connector_not_selected'
    if (expected && deliveries === 1 && !routed) probe = 'ok'
  } catch {
    // No provider input or tool output crosses the fixture boundary.
  }
  process.send?.({ probe })
})

export {}
