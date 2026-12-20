import clsx from 'clsx'

import { t } from '../../../i18n'
import { Heading } from '../Artwork'

import type { LocalAgentStatus } from './agentSetup'
import type { ReactNode } from 'react'

export function SetupScreen({
  title,
  subtitle,
  illustration,
  children,
  actions,
  hint,
  wide,
}: {
  title: string
  subtitle: ReactNode
  illustration?: ReactNode
  children?: ReactNode
  actions: ReactNode
  hint?: ReactNode
  wide?: boolean
}) {
  return (
    <section
      className={`@container m-auto w-full shrink-0 ${wide ? 'max-w-[800px] space-y-5' : 'max-w-[460px] space-y-5'}`}
    >
      {!wide && illustration}
      <header className={clsx('flex items-center gap-4', !wide && 'justify-center text-center')}>
        {wide && illustration}
        <div className="space-y-2">
          <Heading title={title} />
          <p className="text-pretty text-[14.5px] leading-relaxed text-secondary">{subtitle}</p>
        </div>
      </header>
      {children}
      <footer
        className={clsx(
          'flex flex-wrap items-center gap-3',
          wide ? 'justify-end' : 'justify-center [&>button]:min-h-10 [&>button:last-child]:grow',
        )}
      >
        {hint && <p className="mr-auto text-[13px] text-secondary">{hint}</p>}
        {actions}
      </footer>
    </section>
  )
}

const PILL: Record<LocalAgentStatus, { label: string; className: string }> = {
  unavailable: { label: t('Unavailable'), className: 'bg-surface-sunken text-tertiary' },
  ready: { label: t('Ready'), className: 'bg-success/15 text-success' },
  'signed-out': { label: t('Not signed in'), className: 'bg-warning/15 text-warning' },
  missing: { label: t('Not installed'), className: 'bg-surface-sunken text-tertiary' },
  checking: { label: t('Checking…'), className: 'bg-surface-sunken text-tertiary' },
}

export function StatusPill({ status }: { status: LocalAgentStatus }) {
  const pill = PILL[status]

  return (
    <span
      className={clsx(
        'shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-medium',
        pill.className,
      )}
    >
      {pill.label}
    </span>
  )
}
