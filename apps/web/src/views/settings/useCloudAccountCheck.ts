import { useEffect, useState } from 'react'

import { firstChatIssue } from '../onboarding/setup/firstChatIssue'
import type { RuntimeInstance } from '../../types/runtime'
import { BOX_CREATING_POLL_MS } from './boxPresentation'

import type { AgentDevice, AgentDeviceList } from '../../api/device-types'
import type { useRuntimeInstances } from '../../hooks/useRuntimeInstances'

export function cloudSetupPoll(list: AgentDeviceList) {
  return list.devices.some(
    ({ privateComputer, box }) =>
      privateComputer &&
      box &&
      (box.state === 'creating' || box.state === 'connecting' || box.updateStartedAt),
  )
    ? BOX_CREATING_POLL_MS
    : 0
}

// Device presence arrives before the account catalog. Only wait for the newly
// created computer, and let a host with no Pi installation offer other logins.
export function useCloudAccountCheck(
  id: string | undefined,
  computers: AgentDevice[],
  catalog: ReturnType<typeof useRuntimeInstances>,
  accounts: readonly RuntimeInstance[] | undefined,
  close: () => void,
) {
  const device = computers.find((item) => item.deviceId === id)
  const [expired, setExpired] = useState<string>()
  const ready = Boolean(
    accounts &&
    id &&
    (accounts.some(
      (account) => account.local?.deviceId === id && account.apiKeyOf?.scope === 'org',
    ) ||
      firstChatIssue(catalog.instances.filter((item) => item.local?.deviceId === id))),
  )
  // Leave the billing choice and the first turn to the user.

  useEffect(() => {
    if (ready) close()
  }, [ready, close])
  const pending = Boolean(
    accounts &&
    id &&
    id !== expired &&
    device?.box?.state !== 'error' &&
    device?.box?.state !== 'paused' &&
    !catalog.instances.some(
      (item) =>
        item.local?.deviceId === id &&
        item.local.online &&
        item.provider === 'pi' &&
        !item.local.instanceId &&
        item.chat,
    ),
  )
  const online = device?.online
  const { refresh } = catalog

  useEffect(() => {
    if (!pending || !id) return
    const timeout = setTimeout(() => setExpired(id), online ? 15_000 : 60_000)

    return () => clearTimeout(timeout)
  }, [pending, id, online])
  useEffect(() => {
    if (!pending || !online) return
    refresh()
    const timer = setInterval(refresh, BOX_CREATING_POLL_MS)

    return () => clearInterval(timer)
  }, [pending, online, refresh])

  return ready || pending
}
