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
        <MenuContent align={align} className="w-60">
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
