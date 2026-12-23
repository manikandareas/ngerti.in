import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useMacPermissions } from './useMacPermissions'

export function MacPermissionRows({
  state,
  disabled = false,
}: {
  state: ReturnType<typeof useMacPermissions>
  disabled?: boolean
}) {
  const { grants, pending, failed, refresh, requested } = state

  return (
    <div className="divide-y divide-line-control">
      {(['screen', 'accessibility'] as const).map((key) => {
        const allowed = grants?.[key]
        const settings = allowed || requested.has(key)

        return (
          <div key={key} className="flex items-center gap-3 py-3">
            <div className="min-w-0 grow">
              <h2 className="text-sm font-medium">
                {key === 'screen' ? t('Screen Recording') : t('Accessibility')}
              </h2>
              <p className="mt-1 text-[13px] leading-5 text-secondary">
                {key === 'screen'
                  ? t('See what’s on your screen, including other open windows.')
                  : t('Click, type and switch apps on this Mac.')}
              </p>
              {allowed === false && settings && (
                <p className="mt-1 text-xs text-warning">{t('Not allowed')}</p>
              )}
            </div>
            <Button
              size="sm"
              variant="secondary"
              className={allowed ? 'text-success' : ''}
              disabled={disabled || Boolean(pending) || !grants}
              onClick={() => void refresh(settings ? `settings-${key}` : key)}
            >
              {allowed ? t('✓ Allowed') : settings ? t('Open settings') : t('Allow')}
            </Button>
          </div>
        )
      })}
      <div className="flex items-center gap-2 pt-3">
        <p role="status" className="grow text-xs text-secondary">
          {failed
            ? t('Could not check Mac permissions.')
            : pending
              ? t('Checking…')
              : t('In System Settings → Privacy & Security, look for mac-screen-host.')}
        </p>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || Boolean(pending)}
          onClick={() => void refresh()}
        >
          {t('Check again')}
        </Button>
      </div>
    </div>
  )
}

export function MacPermissionSettings() {
  const state = useMacPermissions()

  return <MacPermissionRows state={state} />
}
