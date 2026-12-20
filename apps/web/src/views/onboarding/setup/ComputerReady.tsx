import { useState } from 'react'

import { Scenery } from '../../../components/runtime/Scenery'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { MODES } from '../../settings/thisComputerPresentation'

import { FirstChatRuntimeSelect } from './FirstChatRuntimeSelect'
import { SetupScreen } from './SetupChrome'
import { useFirstChatRuntimes } from './useFirstChatRuntimes'

export function ComputerReady({
  onFinish,
  onStartChat,
  onBack,
  workspaceCreated,
  teamId,
}: {
  onFinish: () => void
  onStartChat: (runtimeId: string, firstBot?: undefined, connectionId?: string) => void
  onBack: () => void
  workspaceCreated: boolean
  teamId?: string
}) {
  const { available, host } = useFirstChatRuntimes(teamId)
  const mode = host.data?.mode
  // A catalog refresh must never switch the account under the Start chat button.
  const [choice, setChoice] = useState<string>()

  if (choice === undefined && available.length === 1) setChoice(available[0].id)
  const active = available.find((runtime) => runtime.id === choice)
  const selected = MODES.find((option) => option.id === mode)
  const subtitle = available.length
    ? t('Your Bot will introduce itself in a private chat.')
    : t('Meet your first Bot in a private chat. Connect an account when you’re ready.')

  return (
    <SetupScreen
      title={workspaceCreated ? t('Your workspace is ready') : t('Welcome to your workspace')}
      illustration={
        <div className="overflow-hidden rounded-2xl">
          <Scenery scene="done" />
        </div>
      }
      subtitle={subtitle}
      hint={selected && t(selected.title)}
      actions={
        <>
          <Button variant="ghost" onClick={onBack}>
            {!available.length && (!mode || mode === 'full_local_runtime')
              ? t('Connect account')
              : t('Back')}
          </Button>
          {active ? (
            <Button
              onClick={() =>
                onStartChat(
                  active.apiKeyOf?.runtimeId ?? active.id,
                  undefined,
                  active.apiKeyOf?.connectionId,
                )
              }
            >
              {t('Start chat')}
            </Button>
          ) : (
            <Button onClick={onFinish}>{t('Open workspace')}</Button>
          )}
        </>
      }
    >
      {available.length > 0 && (
        <div className="grid gap-2 text-left text-sm">
          <span className="font-medium">{t('AI account')}</span>
          <FirstChatRuntimeSelect
            runtimes={available}
            active={active}
            onValueChange={setChoice}
            allowLater
          />
        </div>
      )}
    </SetupScreen>
  )
}
