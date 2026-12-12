// Adapted from shadcn/ui Base Nova Select.
// https://ui.shadcn.com/r/styles/base-nova/select.json — see LICENSE.shadcn
import { Select as SelectPrimitive } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'

export function Select({
  disabled,
  label,
  options,
  placeholder,
  value,
  onValueChange,
}: {
  disabled?: boolean
  label: string
  options: string[]
  placeholder?: string
  value: string
  onValueChange: (value: string) => void
}) {
  return (
    <SelectPrimitive.Root
      disabled={disabled}
      value={value || null}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next)
      }}
    >
      <SelectPrimitive.Trigger data-slot="select-trigger" aria-label={label}>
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
                  <SelectPrimitive.ItemText>{option}</SelectPrimitive.ItemText>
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
