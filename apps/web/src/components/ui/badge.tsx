import clsx from 'clsx'

import type { ComponentProps } from 'react'

const variants = {
  default: 'rounded-md bg-state-selected px-1.5 py-0.5 text-primary',
  outline: 'rounded-md border border-line-control px-1.5 py-0.5 text-secondary',
  subtle: 'text-tertiary',
  attention: 'text-status-attention',
  success: 'text-status-success',
  warning: 'text-status-warning',
  destructive: 'text-status-danger',
}

export function Badge({
  variant = 'default',
  className,
  ...props
}: ComponentProps<'span'> & { variant?: keyof typeof variants }) {
  return (
    <span
      data-slot="badge"
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium tabular-nums',
        variants[variant],
        className,
      )}
      {...props}
    />
  )
}
