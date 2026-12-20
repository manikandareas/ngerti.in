import { useState } from 'react'

import { ModelSelector } from '../../../components/agent/panel/ModelSelector'
import { useAddAgent } from '../../../components/agent/panel/useAddAgent'
import { useRuntimeModelConfig } from '../../../components/agent/panel/useRuntimeModelConfig'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { accountRevision } from '../../../lib/providerPresentation'

import { firstAvatar } from './firstAvatar'
import { FirstBot } from './FirstBot'
import { FirstChatRuntimeSelect } from './FirstChatRuntimeSelect'
import { useFirstChatRuntimes } from './useFirstChatRuntimes'

import type { FirstBotSetup } from '../../../api/proactive'
import type { SessionConfigPick } from '../../../api/session-config-types'

export function CreateFirstBot({
  teamId,
  onFinish,
}: {
  teamId: string
  onFinish: (id?: string, bot?: FirstBotSetup, connectionId?: string) => void
}) {
  const { available, runtimes, issue } = useFirstChatRuntimes(teamId)
  const [selection, setSelection] = useState<string>()
  const [pick, setPick] = useState<SessionConfigPick>({})
  const choose = (id: string) => {
    setSelection(id)
    setPick({})
  }
  const add = useAddAgent(teamId, choose, available)
  // A refresh must not silently replace the account the user saw.

  if (selection === undefined && available.length === 1) setSelection(available[0].id)
  const active = available.find((item) => item.id === selection)
  const runtimeId = active?.apiKeyOf?.runtimeId ?? active?.id
  const connectionId = active?.apiKeyOf?.connectionId
  const control = useRuntimeModelConfig(
    teamId,
    runtimeId,
    pick,
    setPick,
    connectionId,
    true,
    accountRevision(active),
  )
  const missing = Boolean(selection && !active)
  const failed = Boolean(control.error || control.data?.status === 'offline')
  const picker = (
    <div className="space-y-2">
      {add.dialog}
      {issue && (
        <p role="status" className="text-sm text-secondary">
          {issue}
        </p>
      )}
      {runtimes.isError ? (
        <Button type="button" variant="ghost" onClick={() => void runtimes.refetch()}>
          {t('Retry loading accounts')}
        </Button>
      ) : runtimes.isLoading ? (
        <p className="text-sm text-secondary">{t('Checking accounts…')}</p>
      ) : available.length > 0 ? (
        <FirstChatRuntimeSelect
          runtimes={available}
          active={active}
          onValueChange={choose}
          allowLater
        />
      ) : (
        <Button type="button" className="w-full min-h-10" onClick={add.control.onAddAgent}>
          {t('Connect account')}
        </Button>
      )}
      {active &&
        (failed ? (
          <Button type="button" variant="ghost" onClick={control.refresh}>
            {t('Retry loading models')}
          </Button>
        ) : control.loading ? (
          <p className="text-sm text-secondary">{t('Loading models…')}</p>
        ) : (
          control.data?.status !== 'unsupported' && (
            <div className="pt-2">
              <p className="text-sm font-medium">{t('Model')}</p>
              <div className="gb-field gb-picker">
                <ModelSelector hero disabled={false} control={control} />
              </div>
            </div>
          )
        ))}
      {missing && !available.length && (
        <Button type="button" variant="ghost" onClick={() => choose('')}>
          {t('Set up later')}
        </Button>
      )}
    </div>
  )

  return (
    <FirstBot
      picker={picker}
      onDefer={(name, look) => onFinish(undefined, { name, avatar: firstAvatar(look) })}
      disabled={
        missing ||
        runtimes.isLoading ||
        Boolean(active && (failed || control.loading || control.saving))
      }
      connected={Boolean(active)}
      onCreate={({ name, look }) =>
        onFinish(
          runtimeId,
          {
            name,
            avatar: firstAvatar(look),
            ...(active ? { initialSessionConfig: pick } : {}),
          },
          connectionId,
        )
      }
    />
  )
}
