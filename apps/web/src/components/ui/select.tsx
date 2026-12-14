import { Select as SelectPrimitive } from '@base-ui/react/select'
import clsx from 'clsx'
import { Check, ChevronDown } from 'lucide-react'

import { t } from '../../i18n'

import { capCenterClass, fieldClass } from './input-group'

import type { ReactNode } from 'react'

export type AppSelectOption = {
  value: string
  label: ReactNode
  description?: ReactNode
  disabled?: boolean
}

type AppSelectProps = {
  value: string
  onValueChange: (value: string) => void
  options: AppSelectOption[]
  placeholder?: ReactNode
  disabled?: boolean
  autoFocus?: boolean
  id?: string
  ariaLabel?: string
  className?: string
  variant?: 'field' | 'toolbar'
  icon?: ReactNode
  valueLabel?: ReactNode
  triggerClassName?: string
  positionerClassName?: string
  contentClassName?: string
  itemClassName?: string
  onOpenChange?: (open: boolean) => void
  /** `md` (36px) in forms, like a text input; `sm` (32px) beside small Buttons. */
  size?: 'md' | 'sm'
}

function popupOrigin(
  side: 'top' | 'bottom' | 'left' | 'right' | 'inline-end' | 'inline-start' | 'none',
) {
  if (side === 'top') return 'bottom left'
  if (side === 'left') return 'right top'
  if (side === 'right' || side === 'inline-end') return 'left top'

  return 'top left'
}

export function AppSelect({
  value,
  onValueChange,
  options,
  placeholder = t('Select'),
  disabled,
  autoFocus,
  id,
  ariaLabel,
  className,
  triggerClassName,
  positionerClassName,
  contentClassName,
  itemClassName,
  onOpenChange,
  size = 'md',
  variant = 'field',
  icon,
  valueLabel,
}: AppSelectProps) {
  const selected = options.find((option) => option.value === value)

  return (
    <SelectPrimitive.Root
      value={value}
      onValueChange={(nextValue) => onValueChange(nextValue ?? '')}
      disabled={disabled}
      onOpenChange={onOpenChange}
    >
      <div className={clsx('relative', className)}>
        <SelectPrimitive.Trigger
          id={id}
          autoFocus={autoFocus}
          aria-label={ariaLabel}
          className={clsx(
            // A text input shows focus with its border only; drop the inset ring buttons get.
            'inline-flex min-w-0 items-center justify-between gap-2 text-left transition-colors focus-visible:shadow-none disabled:cursor-not-allowed disabled:opacity-50',
            variant === 'toolbar'
              ? 'h-7 max-w-full rounded-md px-1.5 text-[13px] text-secondary hover:bg-state-hover hover:text-primary data-[popup-open]:bg-state-selected focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus'
              : [fieldClass, size === 'sm' ? 'h-8' : 'h-9'],
            triggerClassName,
          )}
        >
          {icon && <span className="flex shrink-0 items-center text-tertiary">{icon}</span>}
          <SelectPrimitive.Value
            placeholder={placeholder}
            className={clsx('min-w-0 flex-1 truncate', variant === 'field' && capCenterClass)}
          >
            {() => (
              <span className={clsx('min-w-0 flex-1 truncate', !selected && 'text-tertiary')}>
                {valueLabel ?? selected?.label ?? placeholder}
              </span>
            )}
          </SelectPrimitive.Value>
          <SelectPrimitive.Icon className="flex h-4 w-4 flex-shrink-0 items-center justify-center text-tertiary">
            <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>

        <SelectPrimitive.Portal>
          <SelectPrimitive.Positioner
            sideOffset={6}
            align="start"
            alignItemWithTrigger={false}
            className={clsx('z-[1000]', positionerClassName)}
          >
            <SelectPrimitive.Popup
              className={(state) =>
                clsx(
                  't-dropdown max-h-[min(18rem,var(--available-height))] min-w-[var(--anchor-width)] max-w-[min(26rem,var(--available-width))] overflow-auto scrollbar-thin rounded-lg border border-line-control/60 bg-main p-0 shadow-[0_4px_6px_-5px_rgba(0,0,0,0.2)]',
                  state.open && 'is-open',
                  state.transitionStatus === 'ending' && 'is-closing',
                  contentClassName,
                )
              }
              style={(state) => ({ transformOrigin: popupOrigin(state.side) })}
            >
              <SelectPrimitive.List>
                {options.map((option) => (
                  <SelectPrimitive.Item
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                    className={(state) =>
                      clsx(
                        'flex min-h-7 cursor-default select-none items-center gap-2 px-2 py-1.5 text-[13px] text-main outline-none transition-colors',
                        state.highlighted && 'bg-state-selected',
                        state.disabled && 'pointer-events-none opacity-50',
                        itemClassName,
                      )
                    }
                  >
                    <span className="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center text-main">
                      <SelectPrimitive.ItemIndicator>
                        <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                      </SelectPrimitive.ItemIndicator>
                    </span>
                    <span className="min-w-0 flex-1">
                      <SelectPrimitive.ItemText>
                        <span className="block truncate">{option.label}</span>
                      </SelectPrimitive.ItemText>
                      {option.description && (
                        <span className="block truncate text-[12px] text-tertiary">
                          {option.description}
                        </span>
                      )}
                    </span>
                  </SelectPrimitive.Item>
                ))}
              </SelectPrimitive.List>
            </SelectPrimitive.Popup>
          </SelectPrimitive.Positioner>
        </SelectPrimitive.Portal>
      </div>
    </SelectPrimitive.Root>
  )
}
