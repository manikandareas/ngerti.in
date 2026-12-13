import type { AgentDevice, DeviceGrant } from './store'

/** This team's grant on the computer, if any. */
export function teamGrant(device: AgentDevice, teamId: string): DeviceGrant | undefined {
  return device.access?.find((grant) => grant.teamId === teamId)
}

/** Who may use the computer in this team, besides its owner and managers. */
export function teamUse(
  device: AgentDevice,
  teamId: string,
): { everyone: boolean; userIds: string[] } {
  const grant = teamGrant(device, teamId)

  return { everyone: grant?.everyone ?? false, userIds: grant?.userIds ?? [] }
}
