import { CheckCircle2, ChevronRight } from 'lucide-react'

import { CloudLogo } from '../../components/CloudLogo'
import { t } from '../../i18n'

import { Logo } from './ConnectorLogo'

import type { AppEntry } from './marketplace'

export function AppLogo({ app }: { app: AppEntry }) {
  if (!app.provider && app.slug !== 'instabox') return <Logo src={app.logo || ''} name={app.name} />

  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line-control/55 bg-surface">
      <CloudLogo provider={app.provider ?? 'instabox'} size={21} />
    </span>
  )
}

export function CatalogPicker({
  apps,
  connected,
  onOpen,
}: {
  apps: AppEntry[]
  connected: Set<string>
  onOpen: (app: AppEntry) => void
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-x-5 gap-y-1">
      {apps.map((app) => (
        <button
          type="button"
          key={app.slug}
          onClick={() => onOpen(app)}
          className="group flex min-w-0 items-center gap-3 rounded-lg p-3 text-left hover:bg-state-hover focus-visible:outline focus-visible:outline-line-active"
        >
          <AppLogo app={app} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[13.5px] font-medium text-main">
              <span className="truncate">{app.name}</span>
              {connected.has(app.slug) && (
                <CheckCircle2
                  aria-label={t('Connected')}
                  className="size-3.5 shrink-0 text-success"
                />
              )}
            </span>
            <span className="mt-0.5 block truncate text-xs text-secondary" title={app.summary}>
              {app.summary}
            </span>
          </span>
          <ChevronRight className="size-3.5 shrink-0 text-tertiary group-hover:text-main" />
        </button>
      ))}
    </div>
  )
}
