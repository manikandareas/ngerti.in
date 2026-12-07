import { ChevronDown, Laptop } from 'lucide-react'

import { t } from '../../i18n'

import { LocalExecSection } from './LocalExecSection'
import { LocalRuntimeSection } from './LocalRuntimeSection'

/**
 * Unified "This computer" card embedded inside Settings → Computers when running
 * in the Desktop App. Low-level execution and local runtime diagnostics live behind
 * the Advanced disclosure rather than separate navigation tabs.
 */
export function ThisComputerCard({
  teamId,
  onOpenConversation,
  defaultExpanded = false,
}: {
  teamId?: string
  onOpenConversation?: (sessionId: string) => void
  defaultExpanded?: boolean
}) {
  return (
    <section
      aria-label={t('This computer')}
      className="mb-6 rounded-xl border border-line-control bg-surface p-5"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-secondary">
          <Laptop className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold text-main">{t('This computer')}</h2>
          <p className="mt-0.5 text-[12.5px] text-tertiary">
            {t(
              'Manage this computer’s connection to Ngertiin. Tasks and routines default to an always-on VPS computer when available.',
            )}
          </p>
        </div>
      </div>

      <details className="group mt-4 border-t border-line-control/70 pt-3" open={defaultExpanded}>
        <summary className="flex cursor-pointer list-none items-center justify-between text-[12.5px] font-medium text-secondary hover:text-main">
          <span>{t('Advanced')}</span>
          <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-4 space-y-8 border-t border-line-control/50 pt-4">
          <LocalRuntimeSection currentTeamId={teamId} onOpenConversation={onOpenConversation} />
          <div className="border-t border-line-control/60 pt-6">
            <LocalExecSection currentTeamId={teamId} onOpenConversation={onOpenConversation} />
          </div>
        </div>
      </details>
    </section>
  )
}
