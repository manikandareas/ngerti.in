import clsx from 'clsx'

import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group'
import { t } from '../../i18n'

import { ExecutionModeArt } from './ExecutionModeArt'
import { MODES } from './thisComputerPresentation'

import type { DesktopMode } from '../../workspace-oauth'

export function ExecutionModePicker({
  value,
  onValueChange,
  disabled,
  busy,
  onboarding = false,
  onRefreshLocal,
}: {
  value: DesktopMode | null
  onValueChange: (mode: DesktopMode) => void
  disabled: boolean
  busy?: boolean
  onboarding?: boolean
  onRefreshLocal?: () => void
}) {
  return (
    <RadioGroup<DesktopMode | null>
      data-settings-row={onboarding ? undefined : t('Execution mode')}
      aria-label={t('Desktop execution mode')}
      aria-busy={busy}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next) onValueChange(next)
      }}
      className={clsx('grid gap-3 @2xl:grid-cols-3', !onboarding && 'py-2')}
    >
      {MODES.map((option) => (
        <RadioGroupItem
          key={option.id}
          value={option.id}
          data-desktop-mode={option.id}
          onClick={
            value === 'full_local_runtime' && option.id === value ? onRefreshLocal : undefined
          }
          className={clsx(
            'computer-mode group grid cursor-pointer items-center gap-x-3 rounded-xl border p-4 text-left transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus data-[disabled]:cursor-wait @2xl:flex @2xl:flex-col @2xl:items-stretch @2xl:px-5',
            onboarding
              ? 'grid-cols-[28%_1fr] border-line-control bg-surface-sheet @2xl:pb-5'
              : 'grid-cols-[30%_1fr] border-transparent @2xl:pb-6',
          )}
        >
          <ExecutionModeArt mode={option.id} />
          <span>
            <span
              className={clsx(
                'flex flex-wrap items-center gap-2 text-main',
                onboarding ? 'text-[15px] font-semibold' : 'text-sm font-medium',
              )}
            >
              {t(option.title)}
              {!onboarding && option.badge && (
                <span className="text-xs font-normal text-tertiary">{t(option.badge)}</span>
              )}
              <span
                aria-hidden
                className="mode-radio ml-auto grid size-4 shrink-0 place-items-center rounded-full border border-line-control"
              >
                {value === option.id && <span className="size-2 rounded-full bg-current" />}
              </span>
            </span>
            <span className="mt-1.5 block text-pretty text-[13px] leading-5 text-secondary">
              {t(option.description)}
            </span>
          </span>
        </RadioGroupItem>
      ))}
    </RadioGroup>
  )
}
