export const CHAT_STREAM_RECONNECT_BASE_MS = 500
export const CHAT_STREAM_RECONNECT_MAX_MS = 5_000
export const CHAT_STREAM_RECONNECT_MAX_ATTEMPTS = 20
export const CHAT_STREAM_FIRST_BYTE_TIMEOUT_MS = 5_000
export const CHAT_STREAM_FIRST_BYTE_MAX_ATTEMPTS = 10
export const CHAT_STREAM_IDLE_TIMEOUT_MS = 45_000
export const CHAT_STREAM_NO_CONTENT_TIMEOUT_MS = 40 * 60_000
export const CHAT_STREAM_IDLE_MAX_ATTEMPTS = 3

/** Escalating deadline for response headers, capped at 30 seconds. */
export function effectiveFirstByteTimeout(consecutiveTimeouts: number): number {
  return CHAT_STREAM_FIRST_BYTE_TIMEOUT_MS + Math.min(consecutiveTimeouts * 3_000, 25_000)
}

export function isAgentGatewayStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timeout)
      reject(new DOMException('Aborted', 'AbortError'))
    }

    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))

      return
    }
    const timeout = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)

    signal.addEventListener('abort', abort, { once: true })
  })
}
