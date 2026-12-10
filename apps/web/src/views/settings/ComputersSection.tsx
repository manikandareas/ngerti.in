import { useState } from 'react'

import { PageAsideContext } from '../../hooks/usePageAside'
import { t } from '../../i18n'
import { usesWorkspaceClient } from '../../workspace-client'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import { AgentSection } from './AgentSection'
import { BillingSection } from './BillingSection'
import { ComputerPlanRow } from './ComputerPlanRow'
import { PersonalComputersPolicy } from './PersonalComputersPolicy'
import { SettingsCard } from './shared'
import { NoTeam, SettingsPageFrame } from './TeamPageSections'
import { ThisComputerCard } from './ThisComputerCard'

import type { AtlasTeam } from '../../types'

const noop = () => {}

/**
 * Unified Computers surface combining VPS computers, other computers, and (on
 * Desktop App) This computer. The team's cloud computer plan lives here too, one
 * level down, since computers are the only thing it pays for.
 */
export function ComputersSection({
  team,
  onOpenConversation,
  initialView = 'computers',
}: {
  team: AtlasTeam | undefined
  onOpenConversation?: (sessionId: string) => void
  /** `plan` lands on Plan & usage, for links that used to open Billing. */
  initialView?: 'computers' | 'plan'
}) {
  const [filter, setFilter] = useState('')
  const [aside, setAside] = useState<HTMLDivElement | null>(null)
  const [view, setView] = useState(initialView)
  const showThisComputer = !usesWorkspaceClient || Boolean(workspaceDesktopBridge())

  if (!team) return <NoTeam />
  const isAdmin = team.role === 'ADMINISTRATOR'

  if (view === 'plan') {
    return (
      <BillingSection teamId={team.id} isAdmin={isAdmin} onBack={() => setView('computers')} />
    )
  }

  return (
    <SettingsPageFrame
      title={t('Computers')}
      subtitle={t('Where your Bots and tasks run: the team’s computers, shared machines and this one.')}
      filter={filter}
      onFilterChange={setFilter}
      searchLabel={t('Search computers')}
      searchPlaceholder={t('Computers|search')}
      centered
    >
      <PageAsideContext.Provider value={aside}>
        <div className="flex min-h-0 flex-1 @container">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <AgentSection
              teamId={team.id}
              isAdmin={isAdmin}
              filter={filter}
              refreshKey={0}
              onCount={noop}
              onLoading={noop}
              header={
                <div className="mb-8 space-y-6 empty:hidden">
                  <SettingsCard className="empty:hidden">
                    <ComputerPlanRow teamId={team.id} onOpen={() => setView('plan')} />
                    <PersonalComputersPolicy team={team} />
                  </SettingsCard>
                  {showThisComputer && (
                    <ThisComputerCard teamId={team.id} onOpenConversation={onOpenConversation} />
                  )}
                </div>
              }
            />
          </div>
          <div ref={setAside} className="flex min-h-0 shrink-0" />
        </div>
      </PageAsideContext.Provider>
    </SettingsPageFrame>
  )
}
