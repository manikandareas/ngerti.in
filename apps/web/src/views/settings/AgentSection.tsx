import './agents.css'
import '../../components/secondary-sidebar/secondary-sidebar.css'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { useAccountLabelledInstances } from '../../hooks/useAccountLabelledInstances'
import { usePageAside } from '../../hooks/usePageAside'
import { useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { useRuntimeQuotas } from '../../hooks/useRuntimeQuotas'
import { useToolbarPrimaryAction } from '../../hooks/useToolbarPrimaryAction'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'

import { AddAgentDialog } from './AddAgentDialog'
import { AgentList } from './AgentList'
import { visibleAgent } from './agentPresentation'
import { BoxSection } from './BoxSection'
import { ReorderableSections } from './ReorderableSections'
import { RuntimeInstanceCard } from './RuntimeInstanceCard'
import { RuntimeQuotaHistory } from './RuntimeQuotaHistory'
import { AGENT_SECTION_IDS, AGENT_SECTION_LABELS } from './sectionOrderPresentation'
import { TokenUsage } from './TokenUsage'
import { useSectionOrder } from './useSectionOrder'

import type { RuntimeInstance, RuntimeQuota } from '../../types/runtime'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'

const PANEL_WIDTH = 'min(420px,50cqw)'
// Matches .t-agent-panel's width transition in agents.css.
const PANEL_CLOSE_MS = 300

export function AgentSection({
  teamId,
  isAdmin,
  filter,
  refreshKey,
  onCount,
  onLoading,
  header,
}: {
  teamId: string
  isAdmin: boolean
  filter: string
  refreshKey: number
  onCount: (count: number) => void
  onLoading: (loading: boolean) => void
  /** Settings shown above the computers, scrolling with them rather than pinned. */
  header?: ReactNode
}) {
  const [adding, setAdding] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Apart from the selection, so the panel keeps its agent while it slides shut.
  const [open, setOpen] = useState(false)
  const aside = usePageAside()
  const catalog = useRuntimeInstances(teamId, refreshKey)
  // A computer holding several accounts for one provider tells its agents apart by account.
  const visible = useAccountLabelledInstances(catalog.instances).filter(visibleAgent)
  const quotas = useRuntimeQuotas(teamId)
  const sectionOrder = useSectionOrder(teamId, AGENT_SECTION_IDS)
  const instances = visible.filter((instance) =>
    instance.label.toLowerCase().includes(filter.trim().toLowerCase()),
  )
  // Search does not close the panel, but a provider signing out removes it.
  const selected = visible.find((instance) => instance.id === selectedId)
  // The control that opened the panel gets focus back when it closes.
  const opener = useRef<HTMLElement | null>(null)
  const close = () => {
    setOpen(false)
    opener.current?.focus()
  }
  // Selecting the open agent again closes its panel.
  const select = (id: string) => {
    if (open && id === selectedId) return close()
    if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement
    setSelectedId(id)
    setOpen(true)
  }
  // Escape from the overview or the panel, but not from a dialog opened on top: those
  // portal outside both and handle their own Escape, though React still bubbles it here.
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || !open) return
    if (event.currentTarget.contains(event.target as Node)) close()
  }

  const { isActive } = useWorkspaceTab()
  const panelShown = isActive && aside !== null && selected !== undefined

  // Any member may add their own computer; the dialog offers a Box only to administrators.
  useToolbarPrimaryAction(isActive ? t('Add computer') : null, () => setAdding(true))
  useEffect(() => {
    onCount(instances.length)
  }, [instances.length, onCount])
  useEffect(() => {
    onLoading(catalog.loading)
  }, [catalog.loading, onLoading])
  // Unmount the agent once the panel has finished sliding shut.
  useEffect(() => {
    if (open || selectedId === null) return
    const timer = setTimeout(() => setSelectedId(null), PANEL_CLOSE_MS)

    return () => clearTimeout(timer)
  }, [open, selectedId])

  return (
    <div
      onKeyDown={closeOnEscape}
      className="t-agents-page flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      {adding && (
        <AddAgentDialog
          key={teamId}
          teamId={teamId}
          onClose={() => setAdding(false)}
          onAdded={select}
        />
      )}
      {catalog.error && (
        <div className="m-4 flex items-center gap-3 rounded-lg border border-error/20 bg-error/5 px-4 py-3 text-sm text-error">
          {catalog.error}
          <button type="button" onClick={catalog.refresh} className="text-secondary underline">
            {t('Retry')}
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-5 pt-2 lg:p-8 lg:pt-2">
        <div className="mx-auto w-full max-w-5xl">
          {header}
          <ReorderableSections
            {...sectionOrder}
            labels={AGENT_SECTION_LABELS}
            sections={{
              boxes: (
                <BoxSection
                  teamId={teamId}
                  instances={catalog.instances}
                  onSelect={select}
                  canCreate={isAdmin}
                />
              ),
              usage: instances.length > 0 && (
                <div className="t-agents-reveal">
                  <RuntimeQuotaHistory teamId={teamId} instances={instances} onSelect={select} />
                  <TokenUsage teamId={teamId} instances={instances} />
                </div>
              ),
              // The retry banner stands in for the list when the catalog failed to load.
              agents: (instances.length > 0 || catalog.loading || !catalog.error) && (
                <AgentList
                  instances={instances}
                  quotas={quotas}
                  selectedId={panelShown && open ? selectedId : null}
                  onSelect={select}
                  loading={catalog.loading}
                  filtered={filter.trim() !== ''}
                />
              ),
            }}
          />
        </div>
      </div>
      {panelShown &&
        createPortal(
          <RuntimeDetailsPanel
            teamId={teamId}
            instance={selected}
            quota={quotas.get(selected.id)}
            isAdmin={isAdmin}
            open={open}
            onClose={close}
            onKeyDown={closeOnEscape}
          />,
          aside,
        )}
    </div>
  )
}

/** The selected agent's details, in the page's aside. */
function RuntimeDetailsPanel({
  teamId,
  instance,
  quota,
  isAdmin,
  open,
  onClose,
  onKeyDown,
}: {
  teamId: string
  instance: RuntimeInstance
  quota?: RuntimeQuota
  isAdmin: boolean
  open: boolean
  onClose: () => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
}) {
  return (
    // Like the dock: the aside's width eases open and shut while the panel content
    // keeps its final width, so the panel never reflows mid-animation.
    <aside
      aria-label={instance.label}
      inert={!open}
      onKeyDown={onKeyDown}
      style={{ '--agent-panel-w': open ? PANEL_WIDTH : '0px' } as CSSProperties}
      className="t-agent-panel flex h-full shrink-0 overflow-hidden border-l border-line-control/60 ssr-panel bg-[rgb(var(--color-surface-sheet))]"
    >
      <div style={{ width: PANEL_WIDTH }} className="flex h-full shrink-0 flex-col">
        <div className="titlebar-drag flex h-[42px] shrink-0 items-center gap-1 border-b border-line-control/60 pl-4 pr-2">
          <h2 className="min-w-0 flex-1 truncate text-[13px] font-medium text-main">
            {t('Runtime')}
          </h2>
          <button
            type="button"
            aria-label={t('Close')}
            onClick={onClose}
            className="titlebar-no-drag flex size-7 items-center justify-center rounded-md text-secondary hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            <X className="size-4" />
          </button>
        </div>
        <div key={instance.id} className="t-agent-panel-body min-h-0 flex-1 overflow-y-auto pb-6">
          <RuntimeInstanceCard
            teamId={teamId}
            instance={instance}
            quota={quota}
            isAdmin={isAdmin}
          />
        </div>
      </div>
    </aside>
  )
}
