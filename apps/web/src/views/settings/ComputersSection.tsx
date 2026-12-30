import { useState } from 'react'

import { CloudPlan, CloudPlanRow } from '../../components/cloud/CloudPlan'
import { MenuItem } from '../../components/ui/menu'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { PageAsideContext } from '../../hooks/usePageAside'
import { useDesktopRuntimeStatus, useDesktopDevice } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import { AgentSection } from './AgentSection'
import { BillingSection } from './BillingSection'
import { ComputerPlanRow } from './ComputerPlanRow'
import { PersonalComputersPolicy } from './PersonalComputersPolicy'
import { NoTeam, SettingsPageFrame } from './TeamPageSections'
import { ThisComputerCard } from './ThisComputerCard'
import { UsageSwitch } from './UsageControls'
import { useDesktopRuntimeAction } from './useDesktopRuntimeAction'

import type { AtlasTeam } from '../../types'

function ignoreAgentSectionMetrics() {
  // ComputersSection does not surface AgentSection's count or loading callbacks.
}

function localRuntimeMenuLabel(phase: string) {
  if (phase === 'running') return t('Stop local runtime')
  if (phase === 'disconnected') return t('Reconnect this computer')

  return t('Start local runtime')
}

/**
 * Unified Computers surface combining VPS computers, other computers, and (on
 * Desktop App) This computer. The team's cloud computer plan lives here too, one
 * level down, since computers are the only thing it pays for.
 */
export function ComputersSection({
  team,
  onSync,
  initialView = 'computers',
}: {
  team: AtlasTeam | undefined
  onSync?: () => void
  /** `plan` lands on Plan & usage, for links that used to open Billing. */
  initialView?: 'computers' | 'plan'
}) {
  const [filter, setFilter] = useState('')
  const [aside, setAside] = useState<HTMLDivElement | null>(null)
  const [view, setView] = useState(initialView)
  const desktop = workspaceDesktopBridge()
  const currentUser = useCurrentUser()
  const userId = currentUser?.id
  const cloud = currentUser?.cloudEnabled
  const device = useDesktopDevice(Boolean(desktop))
  const host = useDesktopRuntimeStatus(userId)
  const phase = host.data?.phase
  const modeMutation = useDesktopRuntimeAction(userId, team?.id)
  const [tab, setTab] = useState<'overview' | 'settings'>('overview')

  if (!team) return <NoTeam />
  const isAdmin = team.role === 'ADMINISTRATOR'

  if (view === 'plan') {
    if (cloud)
      return <CloudPlan teamId={team.id} teamName={team.name} onBack={() => setView('computers')} />

    return <BillingSection teamId={team.id} isAdmin={isAdmin} onBack={() => setView('computers')} />
  }

  return (
    <SettingsPageFrame
      title={t('Computers')}
      searchable={false}
      filter={filter}
      onFilterChange={setFilter}
      searchLabel={t('Search computers')}
      searchPlaceholder={t('Computers|search')}
      inset={false}
    >
      {(header) => (
        <PageAsideContext.Provider value={aside}>
          <div className="flex min-h-0 flex-1 @container">
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <AgentSection
                teamId={team.id}
                isAdmin={isAdmin}
                filter={filter}
                refreshKey={0}
                localMenu={
                  desktop &&
                  device.data &&
                  phase &&
                  phase !== 'unavailable' &&
                  phase !== 'cli-conflict' && (
                    <MenuItem
                      disabled={modeMutation.isPending}
                      onClick={() => modeMutation.mutate(phase === 'running' ? 'stop' : 'start')}
                    >
                      {localRuntimeMenuLabel(phase)}
                    </MenuItem>
                  )
                }
                onCount={ignoreAgentSectionMetrics}
                onLoading={ignoreAgentSectionMetrics}
                overview={tab === 'overview'}
                onFilterChange={setFilter}
                controls={
                  <UsageSwitch
                    label={t('Computers')}
                    options={[
                      { value: 'overview', label: t('Overview') },
                      { value: 'settings', label: t('Settings') },
                    ]}
                    value={tab}
                    onChange={setTab}
                  />
                }
                header={header}
                content={
                  <>
                    {cloud && <CloudPlanRow teamId={team.id} onOpen={() => setView('plan')} />}
                    {desktop?.localRuntime && (
                      <ThisComputerCard
                        teamId={team.id}
                        onSync={onSync}
                        modeMutation={modeMutation}
                        alertsOnly={tab !== 'settings'}
                      />
                    )}
                    {tab === 'settings' && (
                      <section className="mt-7 border-t border-line-control/60 pt-6">
                        <h2 className="text-[15px] font-medium text-main">{t('Workspace')}</h2>
                        <div className="mt-2 divide-y divide-line-control/60 [&>*]:px-0">
                          <PersonalComputersPolicy team={team} />
                          {!cloud && (
                            <ComputerPlanRow teamId={team.id} onOpen={() => setView('plan')} />
                          )}
                        </div>
                        {!cloud && (
                          <p className="mt-2 text-xs leading-5 text-tertiary">
                            {t(
                              'Tasks and routines use an always-on VPS by default when available.',
                            )}
                          </p>
                        )}
                      </section>
                    )}
                  </>
                }
                onSettings={() => setTab('settings')}
                onSync={onSync}
              />
            </div>
            <div ref={setAside} className="flex min-h-0 shrink-0" />
          </div>
        </PageAsideContext.Provider>
      )}
    </SettingsPageFrame>
  )
}
