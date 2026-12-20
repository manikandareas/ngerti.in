import { t } from '../../i18n'
import { useAgentDevices } from '../../views/settings/useAgentDevices'
import { useResumeComputer } from '../../views/settings/useResumeComputer'
import { Button } from '../ui/button'

export function PendingComputer({
  teamId,
  deviceId,
  retry,
}: {
  teamId: string
  deviceId: string
  retry: () => void
}) {
  const devices = useAgentDevices(() => 10_000, JSON.stringify([teamId, deviceId]), { teamId })
  const device = devices.list?.devices.find((item) => item.deviceId === deviceId)
  const { waking, resume } = useResumeComputer(teamId)

  if (!devices.list && !devices.error) return null
  if (device?.box?.state === 'paused' && device.access === 'owner')
    return (
      <Button size="sm" disabled={waking} onClick={() => void resume(deviceId, devices.reload)}>
        {t('Resume computer')}
      </Button>
    )

  return (
    <div className="flex items-center gap-2 text-xs text-secondary">
      {t('This computer is offline.')}
      <Button
        size="sm"
        onClick={() => {
          devices.reload()
          retry()
        }}
      >
        {t('Retry')}
      </Button>
    </div>
  )
}
