import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'

import { parseAtlasError } from '../../../api/errors'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { needsStepUp, withStepUp } from '../../../lib/stepUp'
import { downloadWorkspaceZip } from '../../../workspace-download'
import { workspaceError, workspaceFetch } from '../../../workspace-request'

import { say } from './copy'

export type PreparedExport = {
  id: string
  conversations: number
  files: number
  bytes: number
  omitted: { conversations: number; files: number }
  expiresAt: string
}

const path = (teamId: string, action: string) =>
  `/teams/${encodeURIComponent(teamId)}/cloud/${action}`

// A refused check asks for the authenticator code, then sends the same request again.
const { post } = withStepUp({
  post: async (url: string, body: Record<string, unknown>, key: string) => {
    const response = await workspaceFetch(url, 'POST', body, AbortSignal.timeout(60_000), {
      'Idempotency-Key': key,
    })

    if (!response.ok) throw await workspaceError(response)

    return response.json() as Promise<unknown>
  },
})

/** Repeats an unanswered request under its own key, so trying again cannot act twice. */
export function useExitRequest<T>(teamId: string, action: 'exports' | 'deletions') {
  const client = useQueryClient()
  const user = useCurrentUser()
  const unanswered = useRef<{ request: string; key: string }>(undefined)

  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (body: Record<string, unknown>) => {
      const request = JSON.stringify([teamId, body])

      if (unanswered.current?.request !== request)
        unanswered.current = { request, key: crypto.randomUUID() }

      return (await post(path(teamId, action), body, unanswered.current.key)) as T
    },
    onSuccess: () => {
      unanswered.current = undefined
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['cloud', teamId, user?.id] }),
  })
}

export function useExportDownload(teamId: string) {
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (id: string) => {
      const signal = AbortSignal.timeout(600_000)
      const response = await workspaceFetch(
        path(teamId, `exports/${encodeURIComponent(id)}/download`),
        'GET',
        undefined,
        signal,
      )

      if (!response.ok) throw await workspaceError(response)
      await downloadWorkspaceZip(response, 'ngertiin-private-export.zip', signal)
    },
  })
}

const GONE = new Set(['not_found', 'export_expired'])

export const exportGone = (error: unknown) => GONE.has(parseAtlasError(error).code ?? '')

export function exitError(error: unknown) {
  const { code } = parseAtlasError(error)

  if (needsStepUp(error)) return say('verify')
  if (code === 'reauth_required' || code === 'session_required') return say('signIn')

  return say('failed')
}
