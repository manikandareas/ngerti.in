import { AgentProviderIcon } from '../../../components/agent/panel/icons'
import type { AgentProvider } from '../../../types/runtime'

export function HarnessArt({ provider, ready }: { provider: AgentProvider; ready: boolean }) {
  return (
    <div className="relative h-14 w-24 text-secondary" aria-hidden>
      <svg viewBox="0 0 96 56" fill="none" stroke="currentColor" strokeLinejoin="round">
        <path opacity=".14" d="M2 30l52 26M94 30L42 56M18 23l64 32M78 23L14 55" />
        <path className="fill-surface-sheet" d="M19 34l29-14 29 14v6L48 54 19 40z" />
        <path fill="currentColor" fillOpacity=".05" d="M19 34l29 14 29-14-29-14z" />
        <path fill="currentColor" fillOpacity=".12" d="M48 48v6l29-14v-6z" />
        <path d="M24 39l8 4" opacity=".5" />
        <path
          d="M37 45l3 1.5"
          strokeWidth="2"
          className={ready ? 'text-success' : 'text-tertiary'}
        />
      </svg>
      <AgentProviderIcon
        provider={provider}
        className="absolute left-1/2 top-0 size-7 -translate-x-1/2 text-main motion-safe:transition-transform motion-safe:group-hover:-translate-y-1"
      />
    </div>
  )
}
