import { useEffect, useLayoutEffect, useState } from 'react'

import { HeaderEdge } from '../components/ui/header-edge'
import { t } from '../i18n'
import { isMac } from '../lib/platform'
import { workspaceDesktopBridge } from '../workspace-oauth'

import { openMarketplace, personalApps } from './cloud/marketplace'
import { ComputersSection } from './settings/ComputersSection'
import { ProvidersSection } from './settings/ProvidersSection'
import {
  TEAM_SETTINGS_DEFAULT_SECTION,
  USER_SETTINGS_DEFAULT_SECTION,
  canonicalSection,
  isSettingsSectionVisible,
  settingsNavGroups,
  settingsParent,
  libraryGroup,
} from './settings/settingsNav'
import { SettingsNav } from './settings/SettingsNavPanel'
import { SettingsSectionBody } from './settings/SettingsSectionBody'
import { SectionHeader, SettingsColumn } from './settings/shared'
import {
  ArchivedChatsSection,
  AuditSection,
  MembersSection,
  MemoriesSection,
  SkillsSection,
} from './settings/TeamPageSections'
import { UsageSection } from './settings/UsageSection'

import type { JournalChatTarget } from '../lib/journalEvent'
import type { AtlasTeam, UserInfo } from '../types'
import type { ReactNode } from 'react'

type Props = {
  onOpenMarketplace?: (app?: string) => void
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
  onOpenMarketplace,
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
  const library = Boolean(team && libraryGroup.items.some((item) => item.key === initialSection))
  const navGroups = library
    ? [libraryGroup]
    : settingsNavGroups({
        hasTeam: Boolean(team),
        isAdmin: team?.role === 'ADMINISTRATOR',
        canSync: Boolean(desktop?.localSetup),
        canPickIcon: isMac && Boolean(desktop?.appIcon),
      })
  const [selected, setSelected] = useState(initialSection ?? TEAM_SETTINGS_DEFAULT_SECTION)
  const current = canonicalSection(selected)
  const section = isSettingsSectionVisible(navGroups, current)
    ? current
    : USER_SETTINGS_DEFAULT_SECTION
  const parent = settingsParent(section, navGroups)
  const page = navGroups.flatMap((group) => group.items).find((item) => item.key === parent)
  const [targetRow, setTargetRow] = useState<{ row: string } | null>(
    initialSection === 'device.privacy' ? { row: t('System notifications') } : null,
  )

  useLayoutEffect(() => {
    if (!targetRow) return
    const rows = document.querySelectorAll<HTMLElement>('[data-settings-row]')
    const row = [...rows].find((el) => el.dataset.settingsRow === targetRow.row)

    if (!row) return
    const details = row.closest('details')

    if (details) details.open = true
    row.scrollIntoView({ block: 'center' })
    row.classList.remove('settings-row-flash')
    // Force layout between toggles so a repeated visit restarts the highlight.
    row.getBoundingClientRect()
    row.classList.add('settings-row-flash')
  }, [targetRow, section])

  const select = (key: string, row?: string) => {
    if (key === 'marketplace' || key === 'account.personalCredentials') {
      onClose()
      const provider =
        row === t('Custom MCP')
          ? 'custom-mcp'
          : personalApps.find((app) => app.name === row)?.provider

      if (onOpenMarketplace) onOpenMarketplace(provider)
      else openMarketplace(provider, team?.id)

      return
    }
    const item = navGroups.flatMap((group) => group.items).find((entry) => entry.key === key)
    const tab = item?.tabs?.find(
      (entry) => entry.label === row || (row && entry.rows?.includes(row)),
    )

    if (key === 'workspace.general' && row === t('Audit log')) key = 'workspace.audit'
    if (key === 'workspace.computers' && row === t('Sync my setup')) key = 'preferences.localSetup'
    if (key === 'workspace.computers' && row === t('Plan & usage')) key = 'workspace.billing'
    setSelected(tab?.key ?? key)
    setTargetRow(row ? { row } : null)
  }

  useEffect(() => {
    // A menu can restore focus to its trigger and unmount the dialog before bubbling ends.
    let overlayEscape: KeyboardEvent | undefined

    function rememberOverlay(e: KeyboardEvent) {
      if (
        e.key === 'Escape' &&
        document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]')
      ) {
        overlayEscape = e
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && e !== overlayEscape && !e.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', rememberOverlay, true)
    window.addEventListener('keydown', onKeyDown)

    return () => {
      window.removeEventListener('keydown', rememberOverlay, true)
      window.removeEventListener('keydown', onKeyDown)
    }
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
        key={selected}
        onSync={desktop?.localSetup ? () => select('preferences.localSetup') : undefined}
        initialView={selected === 'workspace.billing' ? 'plan' : 'computers'}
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
    'workspace.members': <MembersSection team={team} currentUserId={user.id} />,
    'workspace.skills': (
      <SkillsSection key={initialFilter} {...pageProps} initialFilter={initialFilter} />
    ),
    'workspace.memories': <MemoriesSection {...pageProps} />,
    'workspace.audit': (
      <AuditSection
        teamId={team?.id}
        onBack={() => select(TEAM_SETTINGS_DEFAULT_SECTION)}
        onOpenConversation={openAuditConversation}
      />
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
        <SettingsNav
          groups={navGroups}
          section={parent}
          library={library}
          onSelect={select}
          onBack={onClose}
        />

        <main className="flex flex-1 min-h-0 min-w-0 flex-col">
          {/* One sheet from the top of the window, as in Linear; no empty title-bar row above it. */}
          <div className="workspace-content-surface flex flex-1 min-h-0 flex-col overflow-hidden">
            {fullHeightSection ?? (
              <HeaderEdge key={section} className="flex-1 overflow-y-auto scrollbar-thin">
                <SettingsColumn>
                  {page?.tabs && (
                    <>
                      <SectionHeader title={page.label} />
                      <div className="-mt-5 mb-7 flex flex-wrap gap-x-5 border-b border-line-control">
                        {page.tabs.map((tab) => (
                          <button
                            key={tab.key}
                            type="button"
                            aria-pressed={section === tab.key}
                            onClick={() => select(tab.key)}
                            className="border-b-2 border-transparent pb-2 text-[13px] font-medium text-tertiary hover:text-main aria-pressed:border-current aria-pressed:text-main"
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {section === 'preferences.localSetup' && (
                    <button
                      type="button"
                      className="mb-5 text-[13px] text-secondary hover:text-main"
                      onClick={() => select('workspace.computers')}
                    >
                      ← {t('Computers')}
                    </button>
                  )}
                  <SettingsSectionBody
                    section={section}
                    team={team}
                    user={user}
                    onUserUpdated={onUserUpdated}
                    onTeamUpdated={onTeamUpdated}
                    onTeamRemoved={onTeamRemoved}
                    onSignOut={onSignOut}
                    onOpenSection={select}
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
