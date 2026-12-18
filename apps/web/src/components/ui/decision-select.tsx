// Adapted from shadcn/ui Base Nova Select.
// https://ui.shadcn.com/r/styles/base-nova/select.json — see LICENSE.shadcn
import { Select as SelectPrimitive } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'

export const filterTriggerClass =
  'flex h-[38px] w-36 items-center justify-between gap-2 rounded-lg border border-line-control bg-surface px-3 text-[13px] text-secondary outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus data-[popup-open]:bg-state-selected [&_svg]:size-4 [&_svg]:shrink-0'

export function Select({
  disabled,
  triggerClassName,
  optionLabel,
  label,
  options,
  placeholder,
  value,
  onValueChange,
}: {
  disabled?: boolean
  triggerClassName?: string
  optionLabel?: (value: string) => string
  label: string
  options: string[]
  placeholder?: string
  value: string
  onValueChange: (value: string) => void
}) {
  return (
    <SelectPrimitive.Root
      disabled={disabled}
      items={
        optionLabel ? options.map((value) => ({ value, label: optionLabel(value) })) : undefined
      }
      value={value || null}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next)
      }}
    >
      <SelectPrimitive.Trigger
        data-slot="select-trigger"
        className={triggerClassName}
        aria-label={label}
      >
        <SelectPrimitive.Value data-slot="select-value" placeholder={placeholder} />
        <SelectPrimitive.Icon render={<ChevronDown />} />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner
          align="start"
          sideOffset={4}
          alignItemWithTrigger={false}
          className="select-positioner decision-select-menu"
        >
          <SelectPrimitive.Popup data-slot="select-content">
            <SelectPrimitive.List>
              {options.map((option) => (
                <SelectPrimitive.Item data-slot="select-item" key={option} value={option}>
                  <SelectPrimitive.ItemText>
                    {optionLabel?.(option) ?? option}
                  </SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator>
                    <Check size={14} />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
