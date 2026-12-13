import { buildAtlasError } from '../atlas/error.ts'

import type { LocalSetupTransport } from './local-setup-host.ts'

type Send = (path: string, init: RequestInit) => Promise<Response>

function instructionPath(teamId: string, id?: string) {
  const base = `/teams/${encodeURIComponent(teamId)}/instructions`

  return id ? `${base}/${encodeURIComponent(id)}` : base
}

function skillPath(teamId: string, leaf: string, scope?: string, query = {}) {
  const params = new URLSearchParams({ ...query, ...(scope === 'personal' ? { scope } : {}) })

  return `/teams/${encodeURIComponent(teamId)}/skills/${leaf}${params.size ? '?' + params.toString() : ''}`
}

/** The same instruction and skill APIs as Electron, using an account-bound workspace transport. */
export function createLocalSetupWorkspaceTransport(send: Send): LocalSetupTransport {
  async function request<T>(path: string, method = 'GET', body?: unknown, timeout = 30_000): Promise<T> {
    const multipart = body instanceof FormData
    const response = await send(`/_workspace${path}`, {
      method,
      headers: {
        'x-ngertiin-client': 'workspace',
        ...(body === undefined || multipart ? {} : { 'content-type': 'application/json' }),
      },
      body: multipart ? body : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    })

    if (!response.ok) {
      const failure = await response.json().catch(() => null) as { error?: { message?: string; code?: string } } | null

      throw buildAtlasError(failure?.error?.message ?? `Workspace request failed (${response.status}).`, failure?.error?.code)
    }

    return response.status === 204 ? (undefined as T) : response.json() as Promise<T>
  }

  return {
    listInstructions: (teamId) => request(instructionPath(teamId)),
    createInstruction: (teamId, input) => request(instructionPath(teamId), 'POST', input),
    updateInstruction: (teamId, id, input) => request(instructionPath(teamId, id), 'PATCH', input),
    deleteInstruction: async (teamId, id) => { await request(instructionPath(teamId, id), 'DELETE') },
    teamSkillsListObjects: (teamId, scope) => request(skillPath(teamId, 'objects', scope)),
    teamSkillsDeleteObject: async (teamId, key, scope) => {
      await request(skillPath(teamId, 'object', scope, { key }), 'DELETE')
    },
    teamSkillsDeleteSkill: (teamId, name, scope) => request(skillPath(teamId, 'skill', scope, { name }), 'DELETE'),
    teamSkillsPutObject: (teamId, key, file, scope) => {
      const form = new FormData()

      form.set('key', key)
      form.set('file', new Blob([new Uint8Array(file.bytes)], { type: file.contentType ?? 'application/octet-stream' }), file.filename)

      return request(skillPath(teamId, 'object', scope), 'POST', form, 120_000)
    },
  }
}
