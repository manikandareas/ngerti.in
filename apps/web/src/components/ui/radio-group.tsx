// Segmented variant adapted from shadcn/ui Base Nova Radio Group.
// https://ui.shadcn.com/r/styles/base-nova/radio-group.json — see LICENSE.shadcn
import { Radio as RadioPrimitive } from '@base-ui/react/radio'
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group'

export function RadioGroup<T>(props: RadioGroupPrimitive.Props<T>) {
  return <RadioGroupPrimitive data-slot="radio-group" {...props} />
}

export function RadioGroupItem<T>(props: RadioPrimitive.Root.Props<T>) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-item"
      className="flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-1 py-1.5 text-center text-[13px] font-medium text-secondary outline-none transition-colors hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus data-[checked]:bg-surface-raised data-[checked]:text-main data-[checked]:shadow-sm data-[checked]:ring-1 data-[checked]:ring-line-control data-[disabled]:cursor-default data-[disabled]:opacity-60"
      {...props}
    />
  )
}
