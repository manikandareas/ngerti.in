import { resolveTeamRuntimeEndpoints } from './runtime-registry'

// One Compose organization per server. Refresh alongside image discovery at
// startup. Browsing accounts never runs a job on a member's computer.
let current: { teamId: string; runtimeId: string; ids: string[] } | undefined

export function orgPiModels(teamId: string, runtimeId: string) {
  if (current?.teamId === teamId && current.runtimeId === runtimeId) return current.ids
}

export async function loadOrgPiModels(teamId: string, runtimeId: string) {
  const endpoints = await resolveTeamRuntimeEndpoints(teamId, 'pi', 'control')
  const endpoint = endpoints.find((item) => item.runtimeId === runtimeId)

  if (!endpoint) return
  const { probeConnectedModels } = await import('./runtime-models')
  const catalog = await probeConnectedModels(teamId, { provider: 'pi' }, endpoint)

  current = { teamId, runtimeId, ids: catalog.models.map(({ id }) => id) }
}
