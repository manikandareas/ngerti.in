import { useQuery } from '@tanstack/react-query'

import { api } from '../api'
import { queryKeys } from '../lib/query/keys'

/** Server presence shared by Code and Settings. A running host may still be connecting. */
export function useTeamComputers(teamId?: string) {
  const devices = useQuery({
    queryKey: queryKeys.teamComputers(teamId ?? ''),
    queryFn: () => api.boxListDevices({ teamId, metrics: false }),
    staleTime: 30_000,
    refetchInterval: 30_000,
    enabled: Boolean(teamId),
    retry: false,
  })

  return devices.data?.devices
}

export function useTeamComputer(teamId: string, computer?: { ownerId: string; deviceId: string }) {
  const devices = useTeamComputers(computer ? teamId : undefined)

  if (!computer) return

  return devices?.find(
    (row) =>
      row.deviceId === computer.deviceId &&
      (!row.ownerUserId || row.ownerUserId === computer.ownerId),
  )
}
