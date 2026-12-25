import { Icon } from './icon'
import { Press } from './press'
import { T } from './text'

import type { LucideIcon } from './icon'
import type { PressProps } from './press'

export function IconButton({
  icon,
  label,
  filled = false,
  tone,
  className = '',
  ...props
}: Omit<PressProps, 'children'> & {
  icon: LucideIcon
  label: string
  filled?: boolean
  tone?: string
}) {
  return (
    <Press
      accessibilityLabel={label}
      className={`size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40 ${
        filled ? 'bg-action-primary' : ''
      } ${className}`}
      {...props}
    >
      <Icon of={icon} className={tone ?? (filled ? 'text-inverse' : 'text-primary')} />
    </Press>
  )
}

const tones = {
  primary: ['bg-action-primary', 'text-inverse'],
  quiet: ['bg-surface-sunken', 'text-primary'],
  danger: ['bg-status-danger', 'text-inverse'],
  accent: ['bg-accent-primary', 'text-onattention'],
} as const

export function BigButton({
  children,
  icon,
  tone = 'primary',
  className = '',
  ...props
}: Omit<PressProps, 'children'> & {
  children: string
  icon?: LucideIcon
  tone?: keyof typeof tones
}) {
  const [fill, ink] = tones[tone]

  return (
    <Press
      className={`kit-button flex-row items-center justify-center gap-2 disabled:opacity-40 ios:rounded-[16px] android:rounded-full ${fill} ${className}`}
      {...props}
    >
      {icon && <Icon of={icon} size={20} className={ink} />}
      <T className={`shrink text-center font-semibold ${ink}`}>{children}</T>
    </Press>
  )
}
