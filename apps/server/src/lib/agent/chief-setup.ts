import { proactiveOwners } from './chief-store'

import { bind, setupJoinedOwner } from './chief-binding'

export async function setChiefOfStaff(
  userId: string,
  teamId: string,
  botId: string,
  expectedChiefRevision: number,
) {
  const scope = { ownerId: userId, teamId }

  await bind(scope, {}, { botId, expectedChiefRevision })
  // Rebind only previously initialized workspaces. Admission and delivery independently
  // repair a missed refresh, and a stale revision can never authorize the old session.
  const existing = await proactiveOwners()
    .find({ ownerId: userId, teamId: { $ne: teamId } }, { projection: { teamId: 1 } })
    .toArray()

  for (const local of existing) await setupJoinedOwner(userId, local.teamId)
  const { proactiveView } = await import('./proactive-settings')

  return proactiveView(scope)
}

export { ensureChief, setupJoinedOwner } from './chief-binding'
