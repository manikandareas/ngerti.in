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
      <div className="mb-3 grid w-full max-w-[440px] gap-3 text-sm text-secondary">
        <p>{t('Resume the computer to continue with the same account.')}</p>
        <Button
          className="min-h-10"
          disabled={waking}
          onClick={() => void resume(deviceId, devices.reload)}
        >
          {t('Resume computer')}
        </Button>
      </div>
    )

  return (
    <div className="mb-3 flex w-full max-w-[440px] items-center justify-between gap-3 rounded-xl bg-surface-sunken px-3 py-2.5 text-sm text-secondary">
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
