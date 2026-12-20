import { t } from '../../i18n'
import { FirstChatRuntimeSelect } from '../../views/onboarding/setup/FirstChatRuntimeSelect'
import { Button } from '../ui/button'

import type { RuntimeInstance } from '../../types/runtime'

export function BotImportGuide({
  busy,
  loading,
  failed,
  selectedId,
  runtimeInstances,
  server,
  destination,
  onSave,
  onChoose,
  onRuntimeChange,
}: {
  busy: boolean
  loading: boolean
  failed: boolean
  selectedId?: string
  runtimeInstances: RuntimeInstance[]
  server: string
  destination: string
  onSave: () => void
  onChoose: () => void
  onRuntimeChange: (id: string) => void
}) {
  return (
    <>
      <details className="space-y-2 rounded-xl bg-surface-sunken px-3 py-2.5">
        <summary className="cursor-pointer font-medium">{t('How to export from Grok Bot')}</summary>
        <p className="text-secondary">
          {t(
            'Save this skill, add it to a temporary helper in Grok Bot, then ask it to prepare a Ngertiin Bot bundle. Choose which Bots, chats and files to include. You will reconnect accounts in Ngertiin.',
          )}
        </p>
        <Button variant="secondary" disabled={busy} onClick={onSave}>
          {t('Save export skill')}
        </Button>
      </details>
      <section className="space-y-2">
        <h3 className="font-medium">{t('Destination runtime')}</h3>
        <FirstChatRuntimeSelect
          active={runtimeInstances.find((item) => item.id === selectedId)}
          runtimes={runtimeInstances}
          onValueChange={onRuntimeChange}
          disabled={busy || !runtimeInstances.length}
        />
        {!runtimeInstances.length && (
          <p role="status" className="text-sm text-secondary">
            {loading
              ? t('Checking accounts…')
              : failed
                ? t('Could not load runtimes')
                : t('Connect an account to get started')}
          </p>
        )}
        <p className="text-secondary">
          {t('The ZIP will be uploaded to your signed-in Ngertiin server')}{' '}
          <strong>{server}</strong>. {t('Imported Bots will use')} <strong>{destination}</strong>.
        </p>
        <p className="text-xs text-tertiary">
          {t(
            'The preview expires after 30 minutes. Existing sign-ins, connector access and full chat history are not transferred.',
          )}
        </p>
      </section>
      <Button
        className="w-full"
        disabled={busy || loading || failed || !selectedId}
        onClick={onChoose}
      >
        {busy ? t('Reading export…') : t('Choose ZIP and preview')}
      </Button>
    </>
  )
}
