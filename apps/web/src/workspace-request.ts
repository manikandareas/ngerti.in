import { workspaceErrorReason } from './workspace-error-reason.ts'
import { buildAtlasError } from '../electron/atlas/error.ts'

const documentRequests = new AbortController()

export const workspaceDocumentSignal = () => documentRequests.signal

export function closeWorkspaceRequests() {
  documentRequests.abort(new DOMException('AccountChangedError', 'AbortError'))
}

export function withQuery(
  path: string,
  query: Record<string, string | number | boolean | undefined>,
) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== false) params.set(key, String(value))
  }

  return params.size > 0 ? `${path}?${params}` : path
}

export function workspaceFetch(
  path: string,
  method: string,
  body: unknown,
  signal: AbortSignal,
  extraHeaders?: Record<string, string>,
): Promise<Response> {
  const requestSignal = AbortSignal.any([signal, documentRequests.signal])
  if (requestSignal.aborted) return Promise.reject(workspaceErrorReason(requestSignal.reason, true))
  const binary = body instanceof FormData || body instanceof Blob

  return fetch(`/_workspace${path}`, {
    method,
    headers: {
      ...extraHeaders,
      'x-ngertiin-client': 'workspace',
      ...(body === undefined || binary ? {} : { 'content-type': 'application/json' }),
    },
    body: binary ? body : JSON.stringify(body),
    redirect: 'error',
    signal: requestSignal,
  })
}

export async function workspaceError(response: Response): Promise<Error> {
  const failure = await response.json().catch(() => null)
  const error = failure?.error

  return buildAtlasError(
    error?.message ?? `Workspace request failed (${response.status}).`,
    error?.code ?? (response.status === 401 ? 'unauthorized' : undefined),
    error?.details,
  )
}

export async function request<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  timeoutMs = 30_000,
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  const response = await workspaceFetch(path, method, body, combined)

  if (!response.ok) throw await workspaceError(response)

  return response.status === 204 ? (undefined as T) : response.json()
}
