import { request, withQuery } from './workspace-request.ts'

const instructions = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/instructions`
const memories = '/agent/memories'
const memory = (id: string) => `${memories}/${encodeURIComponent(id)}`

function skillPath(
  teamId: string,
  path: string,
  scope?: 'personal' | 'team',
  query?: Record<string, string>,
) {
  return withQuery(`/teams/${encodeURIComponent(teamId)}/skills/${path}`, {
    ...query,
    scope: scope === 'personal' ? scope : undefined,
  })
}

export const workspaceKnowledge = {
  atlasListInstructions: (teamId) => request(instructions(teamId)),
  atlasCreateInstruction: (teamId, input) => request(instructions(teamId), 'POST', input),
  atlasUpdateInstruction: (teamId, id, input) =>
    request(`${instructions(teamId)}/${encodeURIComponent(id)}`, 'PATCH', input),
  atlasDeleteInstruction: (teamId, id) =>
    request(`${instructions(teamId)}/${encodeURIComponent(id)}`, 'DELETE'),
  teamSkillsGetManifest: (teamId, scope) => request(skillPath(teamId, 'manifest', scope)),
  teamSkillsListObjects: (teamId, scope) => request(skillPath(teamId, 'objects', scope)),
  teamSkillsGetObject: (teamId, key, scope) => request(skillPath(teamId, 'object', scope, { key })),
  teamSkillsGetHistory: (teamId, name, scope) =>
    request(skillPath(teamId, 'history', scope, { name })),
  teamSkillsPutObject: (teamId, key, file, scope) => {
    const form = new FormData()

    form.set('key', key)
    if (file.createOnly) form.set('createOnly', '1')
    form.set(
      'file',
      new Blob([new Uint8Array(file.bytes)], {
        type: file.contentType || 'application/octet-stream',
      }),
      file.filename,
    )

    return request(skillPath(teamId, 'object', scope), 'POST', form, 120_000)
  },
  teamSkillsDeleteObject: (teamId, key, scope) =>
    request(skillPath(teamId, 'object', scope, { key }), 'DELETE'),
  teamSkillsDeleteSkill: (teamId, name, scope) =>
    request(skillPath(teamId, 'skill', scope, { name }), 'DELETE'),
  teamSkillsPromote: (teamId, name) =>
    request(skillPath(teamId, 'promote', undefined, { name }), 'POST'),
  teamSkillsGithubPreview: (teamId, source, scope) =>
    request(skillPath(teamId, 'github/preview', scope), 'POST', { source }, 120_000),
  teamSkillsGithubInstall: (teamId, input, scope) =>
    request(skillPath(teamId, 'github/install', scope), 'POST', input, 120_000),
  teamSkillsGithubUpdates: (teamId, scope, name) =>
    request(
      skillPath(teamId, 'github/updates', scope, name ? { name } : undefined),
      'POST',
      {},
      180_000,
    ),
  teamSkillsGithubUpdate: (teamId, input, scope) =>
    request(skillPath(teamId, 'github/update', scope), 'POST', input, 180_000),
  agentListMemories: (cursor, limit, teamId, scope = 'personal', state) =>
    request(withQuery(memories, { cursor, limit, teamId, scope, state })),
  agentGetMemory: (id, teamId, scope = 'personal') =>
    request(withQuery(memory(id), { teamId, scope })),
  agentGetMemoryIngestEvent: (sessionId, teamId, eventId) =>
    request(withQuery(`${memories}/ingest/${encodeURIComponent(sessionId)}`, { teamId, eventId })),
  agentGetMemoryAttribution: (sessionId, teamId, turnKey) =>
    request(
      withQuery(`${memories}/attribution/${encodeURIComponent(sessionId)}`, { teamId, turnKey }),
    ),
  agentGetMemoryScorecard: (teamId, ids) =>
    request(withQuery(`${memories}/scorecard`, { teamId, ids: ids?.slice(0, 100).join(',') })),
  agentDeleteMemory: async (id, teamId, scope = 'personal', reason) => {
    await request(
      withQuery(memory(id), { teamId, scope }),
      'DELETE',
      reason?.trim() ? { reason: reason.trim() } : undefined,
    )
  },
  agentRestoreMemory: async (id, teamId, scope = 'personal') => {
    await request(withQuery(`${memory(id)}/restore`, { teamId, scope }), 'POST')
  },
} satisfies Partial<Window['api']>
