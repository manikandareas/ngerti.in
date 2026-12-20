import clsx from 'clsx'
import { Check, ChevronRight, Info } from 'lucide-react'

import type { ReactNode } from 'react'

export function Choice({
  icon,
  label,
  detail,
  onClick,
  selected,
  disabled,
  tail,
}: {
  icon?: ReactNode
  label: string
  detail?: ReactNode
  onClick?: () => void
  selected?: boolean
  disabled?: boolean
  tail?: ReactNode
}) {
  const box = clsx(
    'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors',
    selected ? 'border-accent-primary bg-accent-primary/10' : 'border-line-control',
    onClick &&
      'enabled:hover:border-line-active enabled:hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus disabled:opacity-60',
  )
  const content = (
    <>
      {icon && (
        <span
          className={clsx(
            'grid size-9 shrink-0 place-items-center rounded-[10px]',
            selected ? 'bg-accent-primary/15 text-link' : 'bg-surface-sunken',
          )}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 break-words">
        <span className="block font-medium">{label}</span>
        {detail && (
          <span className="mt-0.5 block text-[12.5px] leading-[17px] text-secondary">{detail}</span>
        )}
      </span>
      {tail ??
        (selected ? (
          <Check className="shrink-0 text-link" size={16} />
        ) : (
          onClick && <ChevronRight size={16} className="shrink-0 text-tertiary" />
        ))}
    </>
  )

  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={box}
      aria-pressed={selected}
      disabled={disabled}
    >
      {content}
    </button>
  ) : (
    <div className={box}>{content}</div>
  )
}

export function Note({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <div
      className={clsx(
        'flex items-start gap-2 rounded-xl px-3 py-2.5 text-[13px] leading-[19px]',
        alert ? 'bg-accent-primary/10' : 'bg-surface-sunken',
      )}
    >
      <Info size={15} className={clsx('mt-0.5 shrink-0', alert ? 'text-link' : 'text-secondary')} />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  )
}
