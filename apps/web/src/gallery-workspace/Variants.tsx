import { option } from './options'

import type { Design, Section } from './options'

export function Variants({
  view,
  variants,
  choice,
  select,
  control,
}: {
  view: Section
  variants: readonly Design[]
  choice: Design
  select: (value: Design) => void
  control: string
}) {
  return (
    <nav aria-label="Desain" className="flex flex-wrap gap-1">
      {variants.map((key) => (
        <button
          key={key}
          className={control}
          aria-pressed={choice === key}
          onClick={() => select(key)}
        >
          {key !== 'actual' && (
            <span className="font-mono text-xs opacity-70">{key.toUpperCase()}</span>
          )}
          {option(key, view).name}
        </button>
      ))}
    </nav>
  )
}
