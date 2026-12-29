import { Dialog } from '@base-ui/react/dialog'
import { Box, Cloud, Laptop, Monitor, X } from 'lucide-react'

import { Choice as RuntimeChoice } from '../../components/runtime/RuntimeChoice'
import { RuntimeArtwork } from '../../components/runtime/RuntimeModal'
import { t } from '../../i18n'

import { CLOUD_COMPUTER_DESCRIPTION, RENTED_COMPUTER_DESCRIPTION } from './boxCreatePresentation'
import { StepActions } from './StepActions'

import type { AgentDevice } from '../../api/device-types'
import type { Scene } from '../../components/runtime/Scenery'
import type { ReactNode } from 'react'

/** One option card in Add agent: an icon, a title and what it does. */
export function Choice({
  icon,
  title,
  description,
  selected,
  disabled,
  onClick,
}: {
  icon: ReactNode
  title: string
  description: string
  selected?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <RuntimeChoice
      label={title}
      icon={icon}
      detail={description}
      selected={selected}
      disabled={disabled}
      onClick={onClick}
    />
  )
}

/** Add computer's first step: a computer rented from Ngertiin or your own. */
export function AddAgentChoices({
  boxAvailable,
  cloudComputer,
  teamAccess,
  footer,
  onCloud,
  onLocal,
  onJoin,
  onCancel,
}: {
  boxAvailable: boolean
  /** The computer offered is a cloud computer on the organization's own server. */
  cloudComputer?: boolean
  teamAccess?: boolean
  footer: HTMLElement | null
  onCloud: () => void
  onLocal?: () => void
  /** Connect your own machine: shows a one-time join command. */
  onJoin: () => void
  onCancel: () => void
}) {
  return (
    <div className="space-y-2">
      <p className="mb-3 text-[13px] text-secondary">
        {t(
          'Your AI account provides the model. Choose a computer where your Bot can work, even when this chat is closed.',
        )}
      </p>
      {boxAvailable &&
        (cloudComputer ? (
          <Choice
            icon={<Cloud className="size-[18px]" />}
            title={teamAccess ? t('Use team AI') : CLOUD_TITLE}
            description={
              teamAccess
                ? t('Create a private computer on your team’s server for your chats.')
                : CLOUD_COMPUTER_DESCRIPTION
            }
            onClick={onCloud}
          />
        ) : (
          <Choice
            icon={<Box className="size-[18px]" />}
            title={t('Rent a computer from Ngertiin')}
            description={RENTED_COMPUTER_DESCRIPTION}
            onClick={onCloud}
          />
        ))}
      {onLocal && (
        <Choice
          icon={<Monitor className="size-[18px]" />}
          title={t('This computer')}
          description={t('Start the local runtime to connect this computer.')}
          onClick={onLocal}
        />
      )}
      <Choice
        icon={<Laptop className="size-[18px]" />}
        title={t('Your own computer')}
        description={t('A laptop or server you run, connected with a one-time command.')}
        onClick={onJoin}
      />
      <StepActions footer={footer} className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md px-3 py-1.5 text-[12.5px] text-secondary hover:bg-state-hover"
        >
          {t('Cancel')}
        </button>
      </StepActions>
    </div>
  )
}

export type Step = 'accounts' | 'choose' | 'local' | 'box'

const TITLE: Record<Step, string> = {
  accounts: t('Connect account'),
  choose: t('Where should your Bot work?'),
  local: t('This computer'),
  box: t('Rent a computer from Ngertiin'),
}
const CLOUD_TITLE = t('Cloud computer')

function accountScene(device?: AgentDevice): Scene {
  const state = device?.box?.state

  if (state === 'paused') return 'sleep'
  if (state === 'creating' || state === 'connecting') return 'wait'

  return device?.online ? 'team' : 'repair'
}

export function AddAgentHeader({
  step,
  device,
  cloud,
  teamAccess,
  initial,
  waiting,
  failed,
}: {
  step: Step
  device?: AgentDevice
  cloud: boolean
  teamAccess: boolean
  initial: boolean
  waiting: boolean
  failed: boolean
}) {
  let scene: Scene = 'computer'

  if (failed) scene = 'repair'
  else if (waiting) scene = 'wait'
  else if (step === 'accounts') scene = accountScene(device)
  else if (step === 'box' || (step === 'choose' && cloud)) scene = 'cloud'
  let title = TITLE[step]

  if (step === 'choose' && cloud && teamAccess) title = t('Your team provides AI access')
  else if (step === 'box' && cloud) title = CLOUD_TITLE
  else if (step === 'choose' && initial) title = TITLE.accounts

  return (
    <>
      <RuntimeArtwork scene={scene} />
      <div className="shrink-0 px-5 pt-4 pr-12">
        <Dialog.Title className="text-[21px] font-semibold leading-7 tracking-tight text-main">
          {title}
        </Dialog.Title>
        <Dialog.Close
          aria-label={t('Close')}
          className="absolute top-3 right-3 grid size-8 place-items-center rounded-full bg-surface-sheet/95 text-main shadow-sm hover:bg-surface-sheet focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          <X className="h-3.5 w-3.5" />
        </Dialog.Close>
      </div>
    </>
  )
}
