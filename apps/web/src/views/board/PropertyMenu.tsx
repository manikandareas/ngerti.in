import clsx from 'clsx'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'

import type { ReactNode } from 'react'

export type PropertyOption = { value: string; label: string; icon?: ReactNode }

/**
 * A value that opens a pick-one menu, styled like the sidebar's menus. Clicks
 * and presses stop here, so a picker inside a card neither opens nor drags it
 * (portal events still bubble through the React tree).
 */
export function PickerMenu({
  label,
  value,
  options,
  disabled,
  onSelect,
  triggerClassName,
  align = 'start',
  heading,
  positionerClassName,
  children,
}: {
  label: string
  value: string
  options: PropertyOption[]
  disabled?: boolean
  onSelect: (value: string) => void
  triggerClassName: string
  align?: 'start' | 'end'
  heading?: string
  /** Lifts the menu above a dialog it opens from. */
  positionerClassName?: string
  children: ReactNode
}) {
  return (
    <span
      className="contents"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <Menu>
        <MenuTrigger
          disabled={disabled}
          aria-label={label}
          title={label}
          className={clsx(
            'outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-60',
            triggerClassName,
          )}
        >
          {children}
        </MenuTrigger>
        <MenuContent align={align} className="w-60" positionerClassName={positionerClassName}>
          {heading && (
            <div className="border-b border-line-control/60 px-2.5 pb-2 pt-1.5 text-[12.5px] text-tertiary">
              {heading}
            </div>
          )}
          {options.map((option) => (
            <MenuItem
              key={option.value}
              icon={option.icon}
              selected={option.value === value}
              onClick={() => {
                if (option.value !== value) onSelect(option.value)
              }}
            >
              <span className="block truncate">{option.label}</span>
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </span>
  )
}

/** A row of the ticket's Properties panel: icon and value, the label as its tooltip. */
export function PropertyMenu({
  label,
  value,
  display,
  options,
  disabled,
  onSelect,
}: {
  label: string
  value: string
  display: ReactNode
  options: PropertyOption[]
  disabled?: boolean
  onSelect: (value: string) => void
}) {
  return (
    <PickerMenu
      label={label}
      heading={label}
      value={value}
      options={options}
      disabled={disabled}
      onSelect={onSelect}
      triggerClassName="-mx-2 flex h-8 w-[calc(100%+16px)] min-w-0 items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-primary hover:bg-state-hover focus-visible:bg-state-hover data-[popup-open]:bg-state-selected"
    >
      {display}
    </PickerMenu>
  )
}

// Menus opened from a dialog or popover sit above it.
const ABOVE = 'z-[1002]'

export const CHIP =
  'inline-flex h-7 min-w-0 max-w-[200px] items-center gap-1.5 rounded-full border border-line-control/70 bg-surface-sheet px-2.5 text-[12.5px] text-secondary outline-none transition-colors hover:border-line-control hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus data-[popup-open]:border-line-control data-[popup-open]:bg-state-selected data-[popup-open]:text-primary'

/** A value chip in a form's toolbar that opens a pick-one menu. */
export function ChipPicker({
  label,
  value,
  options,
  disabled,
  onSelect,
  children,
}: {
  label: string
  value: string
  options: PropertyOption[]
  disabled?: boolean
  onSelect: (value: string) => void
  children: ReactNode
}) {
  return (
    <PickerMenu
      label={label}
      heading={label}
      value={value}
      options={options}
      disabled={disabled}
      onSelect={onSelect}
      positionerClassName={ABOVE}
      triggerClassName={CHIP}
    >
      {children}
    </PickerMenu>
  )
}
