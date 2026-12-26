import { responseErrorCode } from '@/lib/errors'
import { trackInFlight } from '@/lib/event-loop-stall'
import { logEvent, safeRequestPath } from '@/lib/observability'

import type { MiddlewareHandler } from 'hono'

export function requestLog(log: typeof logEvent = logEvent): MiddlewareHandler {
  return async (c, next) => {
    const startedAt = Date.now()
    // Redact before both the request log and the diagnostic snapshot of in-flight requests.
    const path = safeRequestPath(c.req.path)
    const served = trackInFlight(c.req.method, path)

    try {
      await next()
    } finally {
      served()
      const requestId: unknown = c.get('requestId')
      // Set by the auth middleware inside next(); answers "who did this?" for
      // actions like pausing a Box, which leave no other record.
      const userId: unknown = c.get('userId')
      // Set by an MCP mount for `tools/call`: the path alone is the same for every tool.
      const toolName: unknown = c.get('toolName')

      log('info', 'http.request', {
        request_id: typeof requestId === 'string' ? requestId : undefined,
        user_id: typeof userId === 'string' ? userId : undefined,
        method: c.req.method,
        path,
        tool_name: typeof toolName === 'string' ? toolName : undefined,
        status: c.res.status,
        error_code: c.res.status >= 400 ? responseErrorCode(c) : undefined,
        duration_ms: Date.now() - startedAt,
        // e.g. "ngertiin-desktop/0.15.0" — without it, "is this user's client too
        // old?" is unanswerable from logs (3c2e03db post-mortem blind spot).
        client_version: c.req.header('X-Atlas-Client') ?? undefined,
      })
    }
  }
}
