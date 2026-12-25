import { fetch as expoFetch } from 'expo/fetch'
import Constants from 'expo-constants'
import { getLocales } from 'expo-localization'
import { Platform } from 'react-native'

const TIMEOUT_MS = 20_000
// The server knows these two names and shows them as the device.
const CLIENT = `ngertiin-${Platform.OS}/${Constants.expoConfig?.version ?? '0'}`

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function toError(response: Response): Promise<ApiError> {
  const { error } = ((await response.json().catch(() => null)) ?? {}) as {
    error?: { code?: string; message?: string; details?: unknown }
  }

  return new ApiError(
    response.status,
    error?.code ?? 'http_error',
    error?.message ?? `HTTP ${String(response.status)}`,
    error?.details,
  )
}

export type Query = Record<string, string | number | boolean | undefined>
type Options = {
  origin: string
  token: () => Promise<string | null>
  onSignedOut: () => void
  fetch?: typeof fetch
}

export type Api = {
  get<T>(path: string, query?: Query): Promise<T>
  /** `key` is made when the person acts and kept on retry, so a lost reply cannot act twice. */
  send<T>(
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    key?: string,
  ): Promise<T>
  /** No time limit, so a stream can stay open. */
  raw(path: string, init?: RequestInit): Promise<Response>
}

export function createApi({ origin, token, onSignedOut, fetch = expoFetch }: Options): Api {
  // Calls that fail together report their dead session once.
  let ended: string | null = null

  async function raw(path: string, init: RequestInit = {}): Promise<Response> {
    const session = await token()
    const headers = new Headers({
      'X-Atlas-Client': CLIENT,
      'X-Atlas-Locale': getLocales()[0].languageTag,
    })

    if (session) headers.set('Authorization', `Bearer ${session}`)
    new Headers(init.headers).forEach((value, name) => headers.set(name, value))

    const response = await fetch(`${origin}${path}`, { ...init, headers, credentials: 'omit' })

    if (response.ok) return response

    const error = await toError(response)
    // Any other code refuses what was typed or asks for more proof; the session is still good.
    const over = error.status === 401 && ['unauthorized', 'http_error'].includes(error.code)

    // A late reply to an old session must not end the one that replaced it.
    if (over && session && session === (await token()) && session !== ended) {
      ended = session
      onSignedOut()
    }

    throw error
  }

  async function json<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await raw(path, { signal: AbortSignal.timeout(TIMEOUT_MS), ...init })

    return (response.status === 204 ? undefined : await response.json()) as T
  }

  return {
    raw,
    get<T>(path: string, query: Query = {}) {
      const search = new URLSearchParams()

      for (const [name, value] of Object.entries(query))
        if (value !== undefined) search.set(name, String(value))

      const text = search.toString()

      return json<T>(text ? `${path}?${text}` : path)
    },
    send<T>(
      method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      path: string,
      body?: unknown,
      key?: string,
    ) {
      const headers: Record<string, string> = {}

      if (body !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key

      return json<T>(path, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    },
  }
}
