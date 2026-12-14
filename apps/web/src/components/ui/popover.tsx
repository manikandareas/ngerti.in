import { Popover as Primitive } from '@base-ui/react/popover'
import clsx from 'clsx'

import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'

import type { ComponentProps } from 'react'

const Popover = Primitive.Root
const PopoverTrigger = Primitive.Trigger
const PopoverDescription = Primitive.Description
const PopoverTitle = Primitive.Title
const PopoverClose = Primitive.Close

export { Popover, PopoverTrigger, PopoverDescription, PopoverTitle, PopoverClose }

function Popup({
  className,
  padded = true,
  ...props
}: Omit<ComponentProps<typeof Primitive.Popup>, 'className'> & {
  className?: string
  padded?: boolean
}) {
  useSuspendTitlebarDrag(true)

  return (
    <Primitive.Popup
      data-slot="popover-content"
      className={(state) =>
        clsx(
          'titlebar-no-drag t-dropdown flex max-h-[var(--available-height)] max-w-[var(--available-width)] flex-col overflow-hidden rounded-xl border border-line-control bg-surface-raised text-[13px] text-primary shadow-lg outline-none',
          padded && 'p-1',
          state.open && 'is-open',
          state.transitionStatus === 'ending' && 'is-closing',
          className,
        )
      }
      {...props}
    />
  )
}

export function PopoverContent({
  anchor,
  align = 'start',
  side = 'bottom',
  sideOffset = 6,
  ...props
}: ComponentProps<typeof Popup> &
  Pick<Primitive.Positioner.Props, 'align' | 'side' | 'sideOffset' | 'anchor'>) {
  return (
    <Primitive.Portal>
      <Primitive.Positioner
        className="z-[1000]"
        anchor={anchor}
        align={align}
        side={side}
        sideOffset={sideOffset}
      >
        <Popup {...props} />
      </Primitive.Positioner>
    </Primitive.Portal>
  )
}
