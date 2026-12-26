import { useCallback } from 'react'

import { ApiError } from '../../api/client'
import { useConversations, useTeamQuery } from '../../api/hooks'
import { keys } from '../../api/queries'
import { expectedWorkspace } from '../code/groups'

import { parsePatch } from './patch'
import { branchOf, destination, workspacePath } from './ship'

import type { Hunk } from './patch'
import type { GitStatus } from './ship'
import type { Api } from '../../api/client'

export type ReviewFile = {
  path: string
  oldPath?: string
  change: 'added' | 'deleted' | 'changed' | 'renamed'
  added: number
  removed: number
  binary: boolean
}
type Listed = { path: string; oldPath?: string; status: string } & Partial<
  Pick<ReviewFile, 'added' | 'removed' | 'binary'>
>

const CHANGES: Record<string, ReviewFile['change']> = {
  A: 'added',
  '?': 'added',
  C: 'added',
  D: 'deleted',
  R: 'renamed',
}

export async function readReview(api: Api, teamId: string, sessionId: string) {
  const git = await api.get<GitStatus>(workspacePath(sessionId, teamId, 'git'))

  if (!git.available) return null
  const { remote, base } = destination(git)
  // After the status, so a change in between leaves the revision old and the commit refused.
  const diff = await api.get<{ files: Listed[]; truncated: boolean }>(
    `${workspacePath(sessionId, teamId, 'diff')}&mode=task`,
  )

  return {
    revision: git.revision,
    base,
    hasRemote: Boolean(remote),
    branch: branchOf(git.branch),
    truncated: diff.truncated,
    files: diff.files.map(({ path, oldPath, status, added = 0, removed = 0, binary = false }) => ({
      path,
      oldPath,
      change: CHANGES[status.charAt(0)] ?? 'changed',
      added,
      removed,
      binary,
    })),
  }
}

const OFFLINE = ['project_computer_unavailable', 'runtime_unavailable']
const UNSUPPORTED = [
  'project_git_unavailable',
  'project_base_required',
  'project_workspace_missing',
]

export function failureOf(error: unknown): 'offline' | 'unsupported' | 'failed' {
  const code = error instanceof ApiError ? error.code : ''

  if (OFFLINE.includes(code)) return 'offline'

  return UNSUPPORTED.includes(code) ? 'unsupported' : 'failed'
}

/** Everything a Task changed since its base, committed or not: what `ship` would send. */
export function useReview(sessionId: string) {
  const row = useConversations().data?.find((one) => one.sessionId === sessionId)
  const { data, error, refetch } = useTeamQuery({
    key: (server) => keys.review(server, sessionId),
    read: (api, teamId) => readReview(api, teamId, sessionId),
    secret: true,
  })
  const refresh = useCallback(() => void refetch(), [refetch])
  let status: 'loading' | 'ready' | 'offline' | 'unsupported' | 'failed' = 'loading'

  if (error) status = failureOf(error)
  else if (data !== undefined) status = data ? 'ready' : 'unsupported'

  return {
    status,
    revision: data?.revision,
    base: data?.base,
    hasRemote: data?.hasRemote ?? false,
    branch: data?.branch,
    files: data?.files ?? [],
    truncated: data?.truncated ?? false,
    expectedWorkspace: row && expectedWorkspace(row),
    refresh,
  }
}

export async function readPatch(api: Api, teamId: string, sessionId: string, path: string) {
  const { patch, truncated } = await api.get<{ patch: string; truncated: boolean }>(
    `${workspacePath(sessionId, teamId, 'diff')}&mode=task&path=${encodeURIComponent(path)}`,
  )

  return {
    hunks: parsePatch(path, patch),
    truncated,
    binary: /^Binary files .* differ$/m.test(patch),
  }
}

/** One file's hunks, kept in memory only. Pass `enabled` for the pages that are near. */
export function useFilePatch(
  sessionId: string,
  path: string,
  revision: string | undefined,
  enabled: boolean,
): {
  hunks?: Hunk[]
  truncated: boolean
  binary: boolean
  status: 'loading' | 'ready' | 'offline' | 'unsupported' | 'failed'
} {
  const { data, error } = useTeamQuery({
    key: (server) => keys.patch(server, sessionId, path, revision ?? ''),
    read: (api, teamId) => readPatch(api, teamId, sessionId, path),
    secret: true,
    enabled: enabled && revision !== undefined,
  })
  const waiting = data ? 'ready' : 'loading'

  return {
    hunks: data?.hunks,
    truncated: data?.truncated ?? false,
    binary: data?.binary ?? false,
    status: error ? failureOf(error) : waiting,
  }
}
