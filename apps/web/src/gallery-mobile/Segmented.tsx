import clsx from 'clsx'

import { useApp } from './store'

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly (readonly [T, string])[]
  value: T
  onChange: (next: T) => void
  label: string
}) {
  const { os } = useApp()
  const ios = os === 'ios'

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={clsx(
        'mx-5 flex shrink-0',
        ios ? 'rounded-[12px] bg-surface-sunken p-[3px]' : 'gap-2',
      )}
    >
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          onClick={() => onChange(key)}
          className={clsx(
            'min-h-[38px] whitespace-nowrap text-[15px] font-medium',
            ios ? 'flex-1 rounded-[10px]' : 'rounded-[10px] px-4',
            value === key
              ? ios
                ? 'bg-surface-raised text-primary shadow-[0_1px_3px_rgba(0,0,0,0.12)]'
                : 'bg-accent-primary text-onattention'
              : ios
                ? 'text-secondary'
                : 'text-secondary ring-1 ring-inset ring-line-control',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
