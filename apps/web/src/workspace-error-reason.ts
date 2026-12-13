/** Preserve Error/DOMException identities while rejecting with an Error even
 * when a caller supplies an arbitrary AbortSignal reason. */
export function workspaceErrorReason(reason: unknown, aborted = false): Error {
  if (reason instanceof Error) return reason
  if (aborted) return new DOMException(typeof reason === 'string' ? reason : 'Request aborted', 'AbortError')

  return new Error('Workspace operation failed', { cause: reason })
}
