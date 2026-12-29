import type { AgentDevice } from '../../api/device-types'

export function isOwnComputer(device: AgentDevice, userId?: string) {
  return (
    device.privateComputer &&
    device.ownerUserId === userId &&
    device.access === 'owner' &&
    Boolean(device.online || device.box)
  )
}
