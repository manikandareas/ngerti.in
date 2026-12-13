import { downloadWorkspaceZip, maxZipBytes } from './workspace-download.ts'
import { workspaceError, workspaceFetch } from './workspace-request.ts'

import type { AtlasTeam } from './types/team'
import type { TeamImportPreview } from './types/team-migration'

const previewLifetime = 10 * 60_000
let accountScope = new AbortController()
let pending:
  { token: string; archive: File; sha256: string; account: string; expiresAt: number } | undefined
let previewTimer: ReturnType<typeof setTimeout> | undefined

export function discardWorkspaceTeamImport(token?: string) {
  if (!token || token === pending?.token) {
    clearTimeout(previewTimer)
    previewTimer = undefined
    pending = undefined
  }
}

export function clearWorkspaceTeamMigration() {
  accountScope.abort()
  accountScope = new AbortController()
  discardWorkspaceTeamImport()
}

async function activeAccount(signal: AbortSignal) {
  const response = await workspaceFetch('/auth/me', 'GET', undefined, signal)

  if (!response.ok) throw await workspaceError(response)
  const account = (await response.json()) as { id: string }

  return account.id
}

async function upload(
  action: 'preview' | 'import',
  file: File,
  signal: AbortSignal,
  headers: Record<string, string>,
) {
  const response = await workspaceFetch(`/teams/migration/${action}`, 'POST', file, signal, {
    'Content-Type': 'application/zip',
    ...headers,
  })

  if (!response.ok) throw await workspaceError(response)

  return response.json()
}

export const workspaceTeamMigration = {
  atlasPreviewTeamImport: async (): Promise<TeamImportPreview | null> => {
    const scope = accountScope.signal

    discardWorkspaceTeamImport()
    const picker = document.createElement('input')

    picker.type = 'file'
    picker.accept = '.zip,application/zip'
    const archive = await new Promise<File | undefined>((resolve) => {
      const cancel = () => finish()

      function finish(chosen?: File) {
        scope.removeEventListener('abort', cancel)
        resolve(chosen)
      }
      picker.addEventListener('change', () => finish(picker.files?.[0]), { once: true })
      picker.addEventListener('cancel', cancel, { once: true })
      scope.addEventListener('abort', cancel, { once: true })
      picker.click()
    })

    if (!archive || scope.aborted) return null
    if (archive.size > maxZipBytes) throw new Error('Team ZIP exceeds 100 MiB')
    const signal = AbortSignal.any([scope, AbortSignal.timeout(120_000)])
    const account = await activeAccount(signal)
    const preview = (await upload('preview', archive, signal, {
      'X-Migration-Account': account,
    })) as Omit<TeamImportPreview, 'token'>

    signal.throwIfAborted()
    if (!/^[a-f0-9]{64}$/.test(preview.sha256))
      throw new Error('The server did not validate this ZIP')
    const token = crypto.randomUUID()

    pending = {
      token,
      archive,
      sha256: preview.sha256,
      account,
      expiresAt: Date.now() + previewLifetime,
    }
    previewTimer = setTimeout(() => discardWorkspaceTeamImport(token), previewLifetime)

    return { ...preview, token }
  },
  atlasConfirmTeamImport: async (token: string, sourceMember?: string): Promise<AtlasTeam> => {
    const entry = pending

    if (entry?.token !== token) throw new Error('Choose the team ZIP again')
    discardWorkspaceTeamImport(token)
    if (entry.expiresAt <= Date.now()) throw new Error('Choose the team ZIP again')
    const signal = AbortSignal.any([accountScope.signal, AbortSignal.timeout(120_000)])
    const result = (await upload('import', entry.archive, signal, {
      'X-Migration-Account': entry.account,
      'X-Migration-SHA256': entry.sha256,
      ...(sourceMember ? { 'X-Migration-Source-Member': sourceMember } : {}),
    })) as { team: AtlasTeam }

    signal.throwIfAborted()

    return result.team
  },
  atlasExportTeam: async (teamId: string): Promise<boolean> => {
    const signal = AbortSignal.any([accountScope.signal, AbortSignal.timeout(120_000)])
    const account = await activeAccount(signal)
    const response = await workspaceFetch(
      `/teams/${encodeURIComponent(teamId)}/migration/export`,
      'POST',
      undefined,
      signal,
      {
        'X-Migration-Account': account,
      },
    )

    if (!response.ok) throw await workspaceError(response)
    await downloadWorkspaceZip(response, 'ngertiin-team.zip', signal)

    return true
  },
}
