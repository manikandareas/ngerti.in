import clsx from 'clsx'
import { Box, Cloud, Laptop, Monitor } from 'lucide-react'

import { t } from '../../i18n'

import { CLOUD_COMPUTER_DESCRIPTION, RENTED_COMPUTER_DESCRIPTION } from './boxCreatePresentation'
import { StepActions } from './StepActions'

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
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={clsx(
        'flex w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        selected
          ? 'border-action-primary/70 bg-state-selected'
          : 'border-line-control hover:border-line-control hover:bg-state-hover',
      )}
    >
      <span className="mt-0.5 text-secondary">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-main">{title}</span>
        <span className="mt-0.5 block text-[12px] text-tertiary">{description}</span>
      </span>
    </button>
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
      {onLocal && (
        <Choice
          icon={<Monitor className="h-4 w-4" />}
          title={t('This computer')}
          description={t('Start the local runtime to connect this computer.')}
          onClick={onLocal}
        />
      )}
      {boxAvailable &&
        (cloudComputer ? (
          <Choice
            icon={<Cloud className="h-4 w-4" />}
            title={teamAccess ? t('Use team AI') : t('Use a private cloud computer')}
            description={
              teamAccess
                ? t('Create a private cloud computer for your chats on your team’s server.')
                : CLOUD_COMPUTER_DESCRIPTION
            }
            onClick={onCloud}
          />
        ) : (
          <Choice
            icon={<Box className="h-4 w-4" />}
            title={t('Rent a computer from Ngertiin')}
            description={RENTED_COMPUTER_DESCRIPTION}
            onClick={onCloud}
          />
        ))}
      <Choice
        icon={<Laptop className="h-4 w-4" />}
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
