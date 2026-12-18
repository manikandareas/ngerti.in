import { useEffect, useLayoutEffect, useState } from 'react'

import { workspaceDesktopBridge } from '../workspace-oauth'
import { HeaderEdge } from '../components/ui/header-edge'

import { UsageSection } from './settings/UsageSection'
import { ComputersSection } from './settings/ComputersSection'
import { ProvidersSection } from './settings/ProvidersSection'
import { SettingsColumn } from './settings/shared'
import {
  TEAM_SETTINGS_DEFAULT_SECTION,
  USER_SETTINGS_DEFAULT_SECTION,
  canonicalSection,
  isSettingsSectionVisible,
  settingsNavGroups,
} from './settings/settingsNav'
import { SettingsNav } from './settings/SettingsNavPanel'
import { SettingsSectionBody } from './settings/SettingsSectionBody'
import {
  ArchivedChatsSection,
  AuditSection,
  MembersSection,
  MemoriesSection,
  SkillsSection,
} from './settings/TeamPageSections'

import type { JournalChatTarget } from '../lib/journalEvent'
import type { AtlasTeam, UserInfo } from '../types'
import type { ReactNode } from 'react'

type Props = {
  onClose: () => void
  team: AtlasTeam | undefined
  user: UserInfo
  onUserUpdated: (user: UserInfo) => void
  onTeamUpdated: (team: AtlasTeam) => void
  /** The team was deleted (owner) or left (member); the caller drops scope off it. */
  onTeamRemoved: (teamId: string) => void
  onSignOut: () => void
  onOpenConversation?: (sessionId: string) => void
  /** Open a fresh agent chat with a prompt (closes Settings first). */
  onOpenAgentChat?: (prompt: string, options?: { send?: boolean }) => void
  /** Open an audit conversation in the read-only viewer (closes Settings first). */
  onOpenAuditConversation?: (sessionId: string, locate?: JournalChatTarget) => void
  /** Section to land on; an old key for a merged page lands on the page that holds it. */
  initialSection?: string
  /** Search the landing section starts with (a skill deep link names its skill). */
  initialFilter?: string
}

/**
 * Full-screen settings overlay. Rendered only while open (mounted fresh each
 * time) so the active tab/section always reset to their defaults — no effect
 * needed to reconcile state on open.
 */
export function SettingsPage({
  onClose,
  team,
  user,
  onTeamUpdated,
  onTeamRemoved,
  onSignOut,
  onUserUpdated,
  onOpenConversation,
  onOpenAgentChat,
  onOpenAuditConversation,
  initialSection,
  initialFilter,
}: Props) {
  const desktop = workspaceDesktopBridge()
  const navGroups = settingsNavGroups({
    hasTeam: Boolean(team),
    isAdmin: team?.role === 'ADMINISTRATOR',
  })
  // A page this person cannot open (a member following an admin link, no team yet) lands on Profile.
  const landing = canonicalSection(initialSection ?? TEAM_SETTINGS_DEFAULT_SECTION)
  const [section, setSection] = useState<string>(
    isSettingsSectionVisible(navGroups, landing) ? landing : USER_SETTINGS_DEFAULT_SECTION,
  )
  // The setting a search hit named; the page scrolls to it once it has rendered.
  const [targetRow, setTargetRow] = useState<{ row: string } | null>(null)

  useLayoutEffect(() => {
    if (!targetRow) return
    const rows = document.querySelectorAll<HTMLElement>('[data-settings-row]')
    const row = [...rows].find((el) => el.dataset.settingsRow === targetRow.row)

    if (!row) return
    row.scrollIntoView({ block: 'center' })
    row.classList.remove('settings-row-flash')
    // Force layout between toggles so a repeated visit restarts the highlight.
    row.getBoundingClientRect()
    row.classList.add('settings-row-flash')
  }, [targetRow, section])

  const select = (key: string, row?: string) => {
    setSection(canonicalSection(key))
    setTargetRow(row ? { row } : null)
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const openAuditConversation = onOpenAuditConversation
    ? (sessionId: string, locate?: JournalChatTarget) => {
        onClose()
        onOpenAuditConversation(sessionId, locate)
      }
    : undefined
  const pageProps = { teamId: team?.id, currentUserId: user.id, onOpenAgentChat }
  const fullHeightSections: Partial<Record<string, ReactNode>> = {
    'workspace.computers': (
      <ComputersSection
        team={team}
        onSync={desktop?.localSetup ? () => select('preferences.localSetup') : undefined}
        initialView={initialSection === 'workspace.billing' ? 'plan' : 'computers'}
      />
    ),
    'workspace.usage': team && (
      <UsageSection
        isAdmin={team.role === 'ADMINISTRATOR'}
        key={team.id}
        teamId={team.id}
        target={targetRow}
      />
    ),
    'workspace.providers': <ProvidersSection team={team} />,
    'workspace.members': <MembersSection teamId={team?.id} currentUserId={user.id} />,
    'workspace.skills': (
      <SkillsSection key={initialFilter} {...pageProps} initialFilter={initialFilter} />
    ),
    'workspace.memories': <MemoriesSection {...pageProps} />,
    'workspace.audit': (
      <AuditSection teamId={team?.id} onOpenConversation={openAuditConversation} />
    ),
    'workspace.archived': (
      <ArchivedChatsSection
        teamId={team?.id}
        onOpenConversation={(sessionId) => onOpenConversation?.(sessionId)}
      />
    ),
  }
  const fullHeightSection = fullHeightSections[section]

  return (
    <div className="fixed inset-0 z-50 flex flex-col content-canvas text-main">
      <div className="flex min-h-0 flex-1">
        <SettingsNav groups={navGroups} section={section} onSelect={select} onBack={onClose} />

        <main className="flex flex-1 min-h-0 min-w-0 flex-col">
          {/* One sheet from the top of the window, as in Linear; no empty title-bar row above it. */}
          <div className="workspace-content-surface flex flex-1 min-h-0 flex-col overflow-hidden">
            {fullHeightSection ?? (
              <HeaderEdge className="flex-1 overflow-y-auto scrollbar-thin">
                <SettingsColumn>
                  <SettingsSectionBody
                    section={section}
                    team={team}
                    user={user}
                    onUserUpdated={onUserUpdated}
                    onTeamUpdated={onTeamUpdated}
                    onTeamRemoved={onTeamRemoved}
                    onSignOut={onSignOut}
                    onOpenConversation={onOpenConversation}
                    onOpenSection={(key) => select(key)}
                  />
                </SettingsColumn>
              </HeaderEdge>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
