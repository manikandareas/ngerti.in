import { Check, Download, Loader2, RefreshCw } from 'lucide-react'

import { HarnessArt } from '../views/onboarding/setup/HarnessArt'
import { Button } from '../components/ui/button'
import { AGENT_PROVIDER } from '../types/runtime'

import { actions, catalog } from './harnesses'

import type { Status } from './harnesses'

export function HarnessPanel({
  statuses,
  change,
}: {
  statuses: Status[]
  change: (i: number, state: Status) => void
}) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line-control bg-line-control @xl:grid-cols-4">
      {catalog.map(({ id }, i) => {
        const status = statuses[i]
        const label = AGENT_PROVIDER[id].label

        return (
          <div
            key={id}
            className="group flex min-w-0 flex-col items-center gap-2 bg-surface-sheet py-4"
          >
            <HarnessArt provider={id} ready={status === 'Ready'} />
            <span className="text-center text-[13px] font-medium">{label}</span>
            <div aria-live="polite" className="flex h-7 items-center gap-1 text-xs">
              {status === 'Ready' ? (
                <span className="flex items-center gap-1 text-success">
                  <Check size={14} />
                  Ready
                </span>
              ) : status === 'Install' || status === 'Sign in' || status === 'Update' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`${status} ${label}`}
                  onClick={() => change(i, actions[status])}
                >
                  {status === 'Install' ? (
                    <Download size={12} />
                  ) : status === 'Update' ? (
                    <RefreshCw size={12} />
                  ) : null}
                  {status}
                </Button>
              ) : (
                <>
                  <Loader2 className="motion-safe:animate-spin" size={13} />
                  {status}…
                </>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
