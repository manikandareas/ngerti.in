import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { MODES } from '../../settings/thisComputerPresentation'
import { Panorama } from '../Artwork'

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
    ? t('Select a runtime and your first Bot will introduce itself in a private chat.')
    : t(
        'Meet your first Bot in a private chat. You can connect a computer there when you’re ready.',
      )

  return (
    <SetupScreen
      title={workspaceCreated ? t('Your workspace is ready') : t('Welcome to your workspace')}
      illustration={<Panorama scene="ready" />}
      subtitle={subtitle}
      hint={selected && t(selected.title)}
      actions={
        <>
          <Button variant="ghost" onClick={onBack}>
            {!available.length && (!mode || mode === 'full_local_runtime')
              ? t('Connect a runtime')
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
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line-control bg-surface-sheet px-4 py-3 text-[13.5px]">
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
