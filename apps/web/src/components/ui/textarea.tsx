import clsx from 'clsx'
import { forwardRef } from 'react'

import { fieldClass } from './input-group'

import type { ComponentPropsWithoutRef } from 'react'

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  ComponentPropsWithoutRef<'textarea'> & { variant?: 'field' | 'plain' }
>(function Textarea({ className, variant = 'field', ...props }, ref) {
  return (
    <textarea
      ref={ref}
      data-slot="textarea"
      className={clsx(variant === 'field' && [fieldClass, 'min-h-16 py-2'], className)}
      {...props}
    />
  )
})
