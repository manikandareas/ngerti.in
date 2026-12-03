import { inspect } from 'node:util'

export { abortableSleep, isAgentGatewayStatus } from '../../shared/agent-stream-recovery.ts'
export { parseSseEvent } from '../../shared/sse.ts'

export type AgentHttpErrorPayload = {
  code?: string
  message: string
  status: number
  statusText?: string
  requestId?: string
  upstreamStatus?: number
  details?: unknown
  rawBody?: string
}

export {
  agentHttpProductEvent,
  agentReauthenticationEvent,
} from '../../shared/agent-product-events.ts'
export type { AgentHttpProductEvent } from '../../shared/agent-product-events.ts'

export type AgentErrorContext = {
  phase: string
  streamId: string
  sessionId: string
  teamId?: string
  resumeFrom?: number
  reconnectAttempts?: number
  freshRetryAttempts?: number
  initialGatewayRetryAttempts?: number
  explicitResume?: boolean
  shouldResume?: boolean
}

function truncateDiagnostic(value: string, max = 1200): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function stringifyDiagnostic(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'string') return truncateDiagnostic(value)
  try {
    return truncateDiagnostic(JSON.stringify(value))
  } catch {
    return truncateDiagnostic(inspect(value, { depth: 2 }))
  }
}

function httpStatusLine(status: number, statusText?: string): string {
  const suffix = statusText ? ` ${statusText}` : ''

  return `HTTP ${String(status)}${suffix}`
}

export async function readAgentHttpError(res: Response): Promise<AgentHttpErrorPayload> {
  const rawBody = await res.text().catch(() => '')
  let message = httpStatusLine(res.status, res.statusText)
  let code: string | undefined
  let requestId: string | undefined
  let upstreamStatus: number | undefined
  let details: unknown

  if (rawBody.trim()) {
    try {
      const j = JSON.parse(rawBody) as {
        error?: {
          code?: string
          message?: string
          requestId?: string
          upstreamStatus?: number
          details?: unknown
        }
      }

      if (j.error?.code) code = j.error.code
      if (j.error?.message) message = j.error.message
      if (j.error?.requestId) requestId = j.error.requestId
      if (typeof j.error?.upstreamStatus === 'number') upstreamStatus = j.error.upstreamStatus
      if (j.error && 'details' in j.error) details = j.error.details
    } catch {
      // Preserve the gateway/proxy body as diagnostics instead of replacing it
      // with a generic retry message.
    }
  }

  return {
    code,
    message,
    status: res.status,
    statusText: res.statusText,
    requestId,
    upstreamStatus,
    details,
    rawBody: rawBody.trim() ? rawBody : undefined,
  }
}

function formatAgentErrorContext(context: AgentErrorContext): string {
  const fields = [
    `phase=${context.phase}`,
    `streamId=${context.streamId}`,
    `sessionId=${context.sessionId}`,
    context.teamId ? `teamId=${context.teamId}` : undefined,
    context.resumeFrom !== undefined ? `resumeFrom=${String(context.resumeFrom)}` : undefined,
    context.reconnectAttempts !== undefined
      ? `reconnectAttempts=${String(context.reconnectAttempts)}`
      : undefined,
    context.freshRetryAttempts !== undefined
      ? `freshRetryAttempts=${String(context.freshRetryAttempts)}`
      : undefined,
    context.initialGatewayRetryAttempts !== undefined
      ? `initialGatewayRetryAttempts=${String(context.initialGatewayRetryAttempts)}`
      : undefined,
    context.explicitResume !== undefined
      ? `explicitResume=${String(context.explicitResume)}`
      : undefined,
    context.shouldResume !== undefined ? `shouldResume=${String(context.shouldResume)}` : undefined,
  ].filter(Boolean)

  return fields.join(' ')
}

export function formatAgentHttpError(
  error: AgentHttpErrorPayload,
  context: AgentErrorContext,
): string {
  // The vCPU limit's refusal is an answer, not a fault: it already names the limit the team
  // hit and how to lift it (box-vcpu.ts), so diagnostics would only bury the sentence that
  // helps. This is how a send to a paused Box the limit cannot resume reads. Other payment
  // failures keep their diagnostics; their messages are not written to stand on their own.
  if (error.code === 'box_vcpu_limit') return error.message
  const status = httpStatusLine(error.status, error.statusText)
  const headline = error.code
    ? `Agent chat request failed with ${error.code} (${status}).`
    : `Agent chat request failed (${status}).`
  const lines = [headline, error.message]

  if (error.requestId) lines.push(`requestId=${error.requestId}`)
  if (error.upstreamStatus !== undefined)
    lines.push(`upstreamStatus=${String(error.upstreamStatus)}`)
  lines.push(`context=${formatAgentErrorContext(context)}`)
  const details = stringifyDiagnostic(error.details)

  if (details) lines.push(`details=${details}`)
  if (!error.code && error.rawBody) {
    lines.push(`rawResponse=${truncateDiagnostic(error.rawBody.replace(/\s+/g, ' ').trim())}`)
  }

  return lines.join('\n')
}

export function formatAgentSseError(
  error: Record<string, unknown>,
  context: AgentErrorContext,
): string {
  const errorText =
    typeof error.errorText === 'string' && error.errorText.trim()
      ? error.errorText.trim()
      : 'Agent stream emitted an error frame without errorText'
  const code = typeof error.errorCode === 'string' ? error.errorCode : undefined
  const requestId = typeof error.requestId === 'string' ? error.requestId : undefined
  const upstreamStatus = typeof error.upstreamStatus === 'number' ? error.upstreamStatus : undefined
  const details = stringifyDiagnostic(error.details ?? error.diagnostics)
  const lines = [code ? `Agent stream failed with ${code}.` : 'Agent stream failed.', errorText]

  if (requestId) lines.push(`requestId=${requestId}`)
  if (upstreamStatus !== undefined) lines.push(`upstreamStatus=${String(upstreamStatus)}`)
  lines.push(`context=${formatAgentErrorContext(context)}`)
  if (details) lines.push(`details=${details}`)

  return lines.join('\n')
}

export function formatAgentLocalError(message: string, context: AgentErrorContext): string {
  return `${message}\ncontext=${formatAgentErrorContext(context)}`
}

/** Why a send waits, when the server says so (a teammate's computer waits for its owner). */
export async function queuedNotice(
  res: Response,
): Promise<{ message?: string; waitingFor?: string; preparing?: true }> {
  const body = (await res.json().catch(() => null)) as {
    message?: unknown
    waitingFor?: unknown
    status?: unknown
  } | null

  return {
    ...(typeof body?.message === 'string' ? { message: body.message } : {}),
    ...(typeof body?.waitingFor === 'string' ? { waitingFor: body.waitingFor } : {}),
    ...(body?.status === 'preparing' ? { preparing: true as const } : {}),
  }
}
