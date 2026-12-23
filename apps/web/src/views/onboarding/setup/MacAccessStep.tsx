import { Scenery } from '../../../components/runtime/Scenery'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { MacPermissionRows } from '../../settings/MacPermissions'
import { useMacPermissions } from '../../settings/useMacPermissions'

import { SetupScreen } from './SetupChrome'

export function MacAccessStep({
  bridge,
  busy,
  onBack,
  onContinue,
  onSkip,
}: {
  bridge: boolean
  busy: boolean
  onBack: () => void
  onContinue: () => void
  onSkip: () => void
}) {
  const permissions = useMacPermissions()
  const ready = permissions.grants?.screen && permissions.grants.accessibility
  const disabled = busy || Boolean(permissions.pending)

  async function proceed() {
    const current = await permissions.refresh()

    if (current?.screen && current.accessibility) onContinue()
  }

  return (
    <SetupScreen
      title={ready ? t('Your Mac is ready') : t('Control this Mac')}
      subtitle={
        bridge
          ? t(
              'Bots on your server need both permissions to see and control this Mac. Only connect to a server you trust.',
            )
          : t(
              'Optional for local work. Allow both permissions if you want Bots to use apps on your screen.',
            )
      }
      illustration={
        <div className="overflow-hidden rounded-2xl">
          <Scenery scene={ready ? 'done' : 'key'} />
        </div>
      }
      actions={
        <>
          <Button variant="ghost" disabled={disabled} onClick={onBack}>
            {t('Back')}
          </Button>
          {ready ? (
            <Button disabled={disabled} onClick={() => void proceed()}>
              {t('Continue')}
            </Button>
          ) : (
            <Button variant="secondary" disabled={disabled} onClick={onSkip}>
              {bridge ? t('Use thin client for now') : t('Set up later')}
            </Button>
          )}
        </>
      }
    >
      <MacPermissionRows state={permissions} disabled={busy} />
    </SetupScreen>
  )
}
