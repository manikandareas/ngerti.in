import { ChevronDown } from 'lucide-react'
import { useState } from 'react'

import { SummarySection, focusRingClass } from './ChatSummaryRows'

import type { ReactNode } from 'react'

export function BotSection({
  title,
  action,
  defaultExpanded,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
  defaultExpanded?: boolean
}) {
  const [choice, setChoice] = useState<boolean>()

  if (defaultExpanded !== undefined) {
    const open = choice ?? defaultExpanded

    return (
      <section aria-label={title} className="min-w-0">
        <div className="mb-1.5 flex min-h-6 items-center justify-between gap-2 pl-2 pr-1">
          <h3 className="min-w-0 flex-1">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setChoice(!open)}
              className={`group flex max-w-full items-center gap-1 rounded-md px-1 text-left text-sm font-normal text-secondary hover:text-main ${focusRingClass}`}
            >
              <span className="min-w-0 truncate">{title}</span>
              <ChevronDown
                className={`size-3.5 shrink-0 text-tertiary ${open ? 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100' : '-rotate-90'}`}
              />
            </button>
          </h3>
          {action}
        </div>
        <div hidden={!open} className="bot-card p-0.5">
          {children}
        </div>
      </section>
    )
  }

  return <SummarySection title={title}>{children}</SummarySection>
}
