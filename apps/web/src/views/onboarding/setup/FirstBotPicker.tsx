import { ModelSelector } from '../../../components/agent/panel/ModelSelector'
import { RequestAccess } from '../../../components/cloud/CloudNotice'
import { meter, remaining } from '../../../components/cloud/format'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { FirstChatRuntimeSelect } from './FirstChatRuntimeSelect'

import type { useFirstChatRuntimes } from './useFirstChatRuntimes'
import type { ModelControl } from '../../../components/agent/panel/ModelSelector'
import type { useAddAgent } from '../../../components/agent/panel/useAddAgent'
import type { RuntimeInstance } from '../../../types/runtime'

type AccountPickerProps = {
  accounts: ReturnType<typeof useFirstChatRuntimes>
  add: ReturnType<typeof useAddAgent>
  active?: RuntimeInstance
  managed: boolean
  onChoose: (id: string) => void
}

function AccountPickerControl({
  accounts: { runtimes, cloud, available, offer },
  managed,
  active,
  onChoose,
  add,
}: AccountPickerProps) {
  const { onAddAgent } = add.control

  if (runtimes.isError) {
    return (
      <Button type="button" variant="ghost" onClick={() => void runtimes.refetch()}>
        {t('Retry loading accounts')}
      </Button>
    )
  }
  if (runtimes.isLoading || cloud.isLoading)
    return <p className="text-sm text-secondary">{t('Checking accounts…')}</p>
  if (available.length > 0 || offer) {
    return (
      <FirstChatRuntimeSelect
        runtimes={available}
        offerId={offer?.connectionId}
        managed={managed}
        active={active}
        onValueChange={onChoose}
        allowLater
      />
    )
  }

  return (
    <Button type="button" className="w-full min-h-10" onClick={onAddAgent} disabled={!onAddAgent}>
      {t('Connect account')}
    </Button>
  )
}

function ModelPickerControl({ failed, control }: { failed: boolean; control: ModelControl }) {
  if (failed) {
    return (
      <Button type="button" variant="ghost" onClick={control.refresh}>
        {t('Retry loading models')}
      </Button>
    )
  }
  if (control.loading) return <p className="text-sm text-secondary">{t('Loading models…')}</p>
  if (control.data?.status === 'unsupported') return null

  return (
    <details className="pt-1">
      <summary className="cursor-pointer text-[13px] text-secondary">{t('Model settings')}</summary>
      <div className="gb-field gb-picker">
        <ModelSelector hero disabled={false} control={control} />
      </div>
    </details>
  )
}

export function FirstBotPicker({
  teamId,
  failed,
  control,
  missing,
  ...picker
}: AccountPickerProps & {
  teamId: string
  failed: boolean
  control: ModelControl
  missing: boolean
}) {
  const {
    accounts: { cloud, issue, available, offer },
    active,
    onChoose,
    add,
  } = picker
  const { onAddAgent } = add.control

  const ai = cloud.data && meter(cloud.data, 'ai_nano_usd')
  const time = cloud.data && meter(cloud.data, 'computer_seconds')

  return (
    <div className="space-y-2">
      {add.dialog}
      {cloud.data && <RequestAccess teamId={teamId} summary={cloud.data} />}
      {cloud.isError && (
        <Button type="button" variant="ghost" onClick={() => void cloud.refetch()}>
          {t('Retry loading Cloud access')}
        </Button>
      )}
      {issue && (
        <p role="status" className="text-sm text-secondary">
          {issue}
        </p>
      )}
      <AccountPickerControl {...picker} />
      {offer && (
        <div className="flex flex-wrap items-center justify-between gap-1">
          {picker.managed && cloud.data?.trial === 'granted' && (
            <p className="text-xs text-secondary">
              {t('Free trial · {credits} credits · {time} Computer', {
                credits: ai ? remaining(ai) : '0',
                time: time ? remaining(time) : '0',
              })}
            </p>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onAddAgent}
            disabled={!onAddAgent}
          >
            {t('Connect account')}
          </Button>
        </div>
      )}
      {active && <ModelPickerControl failed={failed} control={control} />}
      {missing && !available.length && (
        <Button type="button" variant="ghost" onClick={() => onChoose('')}>
          {t('Set up later')}
        </Button>
      )}
    </div>
  )
}
