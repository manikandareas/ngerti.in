import { useQuery } from '@tanstack/react-query'
import { api } from '../../api'
import { queryKeys } from '../../lib/query/keys'
import { t } from '../../i18n'

export function useProjectComputers(teamId: string) {
  const devices = useQuery({
    queryKey: [...queryKeys.team(teamId), 'project-computers'],
    queryFn: () => api.boxListDevices({ teamId, metrics: false }),
    staleTime: 30_000,
    refetchInterval: 30_000,
    enabled: !!teamId,
    retry: false,
  })

  return devices.data?.devices
}
export function useComputerLabel(teamId: string) {
  const devices = useProjectComputers(teamId)

  return ({ ownerId, deviceId }: { ownerId: string; deviceId: string }) => {
    const match = devices?.find(
      (row) => row.deviceId === deviceId && (!row.ownerUserId || row.ownerUserId === ownerId),
    )

    return (
      (match?.label || t('Computer') + ' · ' + deviceId.slice(-6)) +
      (match?.online === false ? ' · ' + t('Offline') : '')
    )
  }
}
