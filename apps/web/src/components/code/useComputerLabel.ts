import { useTeamComputers } from '../../hooks/useTeamComputers'
import { t } from '../../i18n'

export function useComputerLabel(teamId: string) {
  const devices = useTeamComputers(teamId)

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
