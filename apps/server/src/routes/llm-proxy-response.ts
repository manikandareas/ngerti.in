import { extractUpstreamTokenUsage, meterEventStream } from '@/lib/agent/providers'
import { logError } from '@/lib/observability'

import type { ProxyProviderKind } from './llm-proxy-requests'
import type { LlmProxyTokenClaims, ProviderUsageStore } from '@/lib/agent/providers'

/** Return only the allowed upstream headers. Record customer-key usage once the response completes. */
export async function customerResponse(
  upstream: Response,
  store: ProviderUsageStore,
  claims: LlmProxyTokenClaims,
  {
    provider,
    requestedModel,
    museModels,
  }: {
    provider: ProxyProviderKind
    requestedModel?: string
    museModels: boolean
  },
) {
  const responseContentType = upstream.headers.get('content-type') ?? ''
  const isEventStream = responseContentType.toLowerCase().includes('text/event-stream')
  const responseHeaders = new Headers()

  for (const headerName of ['content-type', 'cache-control', 'x-request-id', 'retry-after']) {
    const val = upstream.headers.get(headerName)

    if (val) responseHeaders.set(headerName, val)
  }

  // The offline model picker never needs a key. MSP also reads its live catalog on
  // startup. That lookup is scoped to the turn, but must not consume a second run.
  if (museModels)
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders })

  const record = (usage: ReturnType<typeof extractUpstreamTokenUsage>) =>
    void store
      .recordUsage({
        teamId: claims.teamId,
        actorId: claims.actorId,
        connectionId: claims.connectionId,
        runId: claims.runId,
        provider,
        ...((usage.model ?? requestedModel) ? { model: usage.model ?? requestedModel } : {}),
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        totalTokens: usage.totalTokens,
        costUsd: usage.costUsd,
      })
      .catch((error: unknown) => {
        logError('agent.llm_proxy.usage_record_failed', error, {
          team_id: claims.teamId,
          connection_id: claims.connectionId,
        })
      })

  if (isEventStream && upstream.body) {
    // Recorded once the stream ends, with the usage its events carried (T2).
    return new Response(meterEventStream(upstream.body, record), {
      status: upstream.status,
      headers: responseHeaders,
    })
  }

  const responseText = await upstream.text()

  if (upstream.ok && responseContentType.toLowerCase().includes('application/json')) {
    try {
      record(extractUpstreamTokenUsage(JSON.parse(responseText) as unknown))
    } catch {
      /* Non-JSON body or partial payload; do not block upstream response. */
    }
  }

  return new Response(responseText, {
    status: upstream.status,
    headers: responseHeaders,
  })
}
