import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { PixelIcon } from '../../secondary-sidebar/PixelIcon'

import { SummarySection, focusRingClass } from './ChatSummaryRows'

import type { ReactNode } from 'react'

export function BotSection({
  title,
  action,
  disclosure,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
  disclosure?: {
    icon: 'Activity' | 'Goals' | 'Routines' | 'Files'
    count?: number
    expanded?: boolean
  }
}) {
  const [choice, setChoice] = useState<boolean>()

  if (disclosure) {
    const { icon, count } = disclosure
    const open = choice ?? disclosure.expanded ?? Boolean(count)

    return (
      <section aria-label={title} className="min-w-0 py-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="min-w-0 flex-1">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setChoice(!open)}
              className={`flex max-w-full items-center gap-2.5 rounded-lg px-1.5 py-2.5 text-sm font-semibold text-main hover:bg-state-hover ${focusRingClass}`}
            >
              <PixelIcon name={icon} />
              {title}
              {Boolean(count) && (
                <span className="font-mono text-xs font-normal text-tertiary">{count}</span>
              )}
              <ChevronRight className={`size-3.5 text-tertiary ${open ? 'rotate-90' : ''}`} />
            </button>
          </h3>
          {action}
        </div>
        <div hidden={!open} className="mt-1 pb-1">
          {children}
        </div>
      </section>
    )
  }

  return <SummarySection title={title}>{children}</SummarySection>
}
