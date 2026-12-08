import { useState } from 'react'

import { PageAsideContext } from '../../hooks/usePageAside'
import { t } from '../../i18n'
import { usesWorkspaceClient } from '../../workspace-client'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import { AgentSection } from './AgentSection'
import { PersonalComputersPolicy } from './PersonalComputersPolicy'
import { NoTeam, SettingsPageFrame } from './TeamPageSections'
import { ThisComputerCard } from './ThisComputerCard'

import type { AtlasTeam } from '../../types'

const noop = () => {}

/** Unified Computers surface combining VPS computers, other computers, and (on Desktop App) This computer. */
export function ComputersSection({
  team,
  onOpenConversation,
}: {
  team: AtlasTeam | undefined
  onOpenConversation?: (sessionId: string) => void
}) {
  const [filter, setFilter] = useState('')
  const [aside, setAside] = useState<HTMLDivElement | null>(null)
  const showThisComputer = !usesWorkspaceClient || Boolean(workspaceDesktopBridge())

  if (!team) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Computers')}
      filter={filter}
      onFilterChange={setFilter}
      searchLabel={t('Search computers')}
      searchPlaceholder={t('Computers|search')}
    >
      <PageAsideContext.Provider value={aside}>
        <div className="flex min-h-0 flex-1 @container">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {team.role === 'ADMINISTRATOR' && team.allowPersonalComputers !== undefined && (
              <div className="shrink-0 px-5 pt-5 lg:px-8 lg:pt-6">
                <div className="mx-auto w-full max-w-5xl">
                  <PersonalComputersPolicy team={team} />
                </div>
              </div>
            )}
            {showThisComputer && (
              <div className="shrink-0 px-5 pt-5 lg:px-8 lg:pt-6">
                <div className="mx-auto w-full max-w-5xl">
                  <ThisComputerCard teamId={team.id} onOpenConversation={onOpenConversation} />
                </div>
              </div>
            )}
            <AgentSection
              teamId={team.id}
              isAdmin={team.role === 'ADMINISTRATOR'}
              filter={filter}
              refreshKey={0}
              onCount={noop}
              onLoading={noop}
            />
          </div>
          <div ref={setAside} className="flex min-h-0 shrink-0" />
        </div>
      </PageAsideContext.Provider>
    </SettingsPageFrame>
  )
}
