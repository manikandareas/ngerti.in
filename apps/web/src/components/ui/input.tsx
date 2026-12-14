import { Input as InputPrimitive } from '@base-ui/react/input'
import clsx from 'clsx'
import { forwardRef } from 'react'

import { fieldClass } from './input-group'

import type { ComponentPropsWithoutRef } from 'react'

type InputProps = Omit<ComponentPropsWithoutRef<typeof InputPrimitive>, 'className'> & {
  className?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, ...props },
  ref,
) {
  return (
    <InputPrimitive
      ref={ref}
      data-slot="input"
      className={clsx(fieldClass, 'h-8 min-w-0', className)}
      {...props}
    />
  )
})
