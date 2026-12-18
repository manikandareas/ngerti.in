import {
  Archive,
  Brain,
  ChartNoAxesCombined,
  Info,
  CircleUserRound,
  FileText,
  KeyRound,
  Monitor,
  Settings,
  SlidersHorizontal,
  Sparkles,
  UserLock,
  Users,
} from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { LucideIcon } from 'lucide-react'

export type SettingsNavItem = {
  key: string
  label: string
  icon: LucideIcon
  subpages?: string[]
  tabs?: { key: string; label: string; rows?: string[] }[]
  /** Row labels on the page, so search finds a setting and not only its page. */
  rows?: string[]
}

export type SettingsNavGroup = {
  title: string
  items: SettingsNavItem[]
}

/** Who is looking: decides which groups and pages Settings offers. */
export type SettingsAudience = {
  hasTeam: boolean
  isAdmin: boolean
  canSync?: boolean
  canPickIcon?: boolean
}

export const USER_SETTINGS_DEFAULT_SECTION = 'account.profile'
export const TEAM_SETTINGS_DEFAULT_SECTION = 'workspace.general'
export const MY_PREFERENCES_DEFAULT_SECTION = 'device.appearance'

/** Sections merged into another page; old links and shortcuts land on the page that holds them. */
const SECTION_ALIASES: Partial<Record<string, string>> = {
  'device.localRuntime': 'workspace.computers',
  'device.localExec': 'workspace.computers',
  'device.privacy': 'preferences.code',
  'account.devices': 'account.security',
  'account.mfa': 'account.security',
  'workspace.billing': 'workspace.computers',
}

export function canonicalSection(section: string): string {
  return SECTION_ALIASES[section] ?? section
}

/** Team pages that live in Settings, by the workspace page key their links resolve to. */
const SETTINGS_SECTION_FOR_PAGE: Partial<Record<string, string>> = {
  'team.agents': 'workspace.computers',
  'team.agent-skills': 'workspace.skills',
  'team.agent-memories': 'workspace.memories',
}

export function settingsSectionForPage(key: string): string | undefined {
  return SETTINGS_SECTION_FOR_PAGE[key]
}

/**
 * Where a link to a page hosted in Settings lands: the section, its search, and
 * the team whose Settings it opens. Undefined when the page is not in Settings;
 * null when the link names a team the viewer is not in, so nothing opens.
 */
export function settingsLinkTarget(
  navigation: { active: string; scope: { teamId: string }; filter?: string },
  teamIds: readonly string[],
): { section: string; filter?: string; teamId: string } | null | undefined {
  const section = settingsSectionForPage(navigation.active)

  if (!section) return undefined
  const { teamId } = navigation.scope

  return teamIds.includes(teamId) ? { section, filter: navigation.filter, teamId } : null
}

export const libraryGroup: SettingsNavGroup = {
  title: t('Library'),
  items: [
    { key: 'workspace.skills', label: t('Skills'), icon: Sparkles },
    { key: 'workspace.memories', label: t('Memories'), icon: Brain },
  ],
}

export function settingsNavGroups({
  hasTeam,
  isAdmin,
  canSync,
  canPickIcon,
}: SettingsAudience): SettingsNavGroup[] {
  const personal: SettingsNavGroup = {
    title: t('Personal'),
    items: [
      {
        key: 'account.profile',
        label: t('Profile'),
        icon: CircleUserRound,
        rows: [t('Profile picture'), t('Name'), t('Username'), t('Email'), t('Log out')],
      },
      {
        key: 'device.appearance',
        label: t('Preferences'),
        icon: SlidersHorizontal,
        tabs: [
          {
            key: 'device.appearance',
            label: t('Appearance'),
            rows: [t('Theme'), t('Language'), ...(canPickIcon ? [t('App icon')] : [])],
          },
          {
            key: 'preferences.code',
            label: t('Tasks and messages'),
            rows: [
              t('Send message'),
              t('While working'),
              t('Edit last queued message'),
              t('Working tasks'),
              t('Activity'),
              t('Notifications'),
              t('Message previews'),
              t('System notifications'),
              t('Automatic task titles'),
              t('Text suggestions'),
              t('Voice input'),
              t('Prompt link previews'),
              t('Read selection aloud'),
              t('Confirm before discarding a draft'),
              t('Open automatically'),
              t('Changes after a turn'),
              t('Newly linked pull requests'),
              t('New subagents'),
            ],
          },
          { key: 'preferences.keyboard', label: t('Keyboard shortcuts') },
        ],
      },
      {
        key: 'account.security',
        label: t('Security'),
        icon: UserLock,
        tabs: [
          {
            key: 'account.security',
            label: t('Sign-in'),
            rows: [t('Signed-in devices'), t('Two-factor authentication'), t('Passkeys')],
          },
          { key: 'account.personalCredentials', label: t('Personal credentials') },
        ],
      },
    ],
  }
  if (!hasTeam) return [personal]

  const bots: SettingsNavGroup = {
    title: t('Bots'),
    items: [
      {
        key: 'preferences.instructions',
        label: t('Instructions'),
        icon: FileText,
        tabs: [
          {
            key: 'preferences.instructions',
            label: t('Personal'),
            rows: [t('Personal instructions')],
          },
          { key: 'workspace.instructions', label: t('Workspace'), rows: [t('Team instructions')] },
        ],
      },
      {
        key: 'workspace.computers',
        label: t('Computers'),
        icon: Monitor,
        subpages: ['preferences.localSetup'],
        rows: [
          t('Plan & usage'),
          t('Personal computers'),
          ...(canSync ? [t('This computer'), t('Execution mode'), t('Sync my setup')] : []),
        ],
      },
      {
        key: 'workspace.usage',
        label: t('Usage'),
        icon: ChartNoAxesCombined,
        rows: [t('Cost'), t('Tokens'), t('Limits'), t('Token usage')],
      },
    ],
  }
  if (isAdmin)
    bots.items.push({
      key: 'workspace.providers',
      label: t('AI Providers'),
      icon: KeyRound,
      rows: [t('API keys')],
    })

  const workspace: SettingsNavGroup = {
    title: t('Workspace'),
    items: [
      {
        key: 'workspace.general',
        label: t('General'),
        icon: Settings,
        subpages: isAdmin ? ['workspace.audit'] : [],
        rows: [
          t('Workspace icon'),
          t('Name'),
          t('Team ID'),
          ...(isAdmin
            ? [
                t('Allowed email domains'),
                t('New connections'),
                t('Google OAuth client'),
                t('Data migration'),
                t('Audit log'),
                t('Delete workspace'),
              ]
            : []),
          t('Leave workspace'),
        ],
      },
      { key: 'workspace.members', label: t('Members'), icon: Users },
      { key: 'workspace.archived', label: t('Archived'), icon: Archive },
    ],
  }
  return [personal, bots, workspace]
}

export function settingsParent(key: string, groups: SettingsNavGroup[]) {
  return (
    groups
      .flatMap((group) => group.items)
      .find((item) => item.subpages?.includes(key) || item.tabs?.some((tab) => tab.key === key))
      ?.key ?? key
  )
}

export function isSettingsSectionVisible(groups: SettingsNavGroup[], section: string): boolean {
  const key = canonicalSection(section)
  if (key === 'device.updates') return true
  const parent = settingsParent(key, groups)
  return groups.some((group) => group.items.some((item) => item.key === parent))
}

export type SettingsSearchHit = SettingsNavItem & {
  /** Rows on the page that match; empty when only the page name matched. */
  matchedRows: string[]
}

/** Pages whose name or rows match the query, grouped like the nav; rows match on their own. */
export function searchSettingsNavGroups(
  groups: SettingsNavGroup[],
  query: string,
): { title: string; items: SettingsSearchHit[] }[] {
  const needle = query.trim().toLowerCase()
  const hits = (item: SettingsNavItem): SettingsSearchHit | null => {
    const rows = item.tabs?.flatMap((tab) => [tab.label, ...(tab.rows ?? [])]) ?? item.rows ?? []
    const matchedRows = needle ? rows.filter((row) => row.toLowerCase().includes(needle)) : []
    const pageMatches = !needle || item.label.toLowerCase().includes(needle)

    return pageMatches || matchedRows.length > 0 ? { ...item, matchedRows } : null
  }

  return groups
    .map((group) => {
      const items = group.items.flatMap((item) => hits(item) ?? [])
      if (needle && group.items.some((item) => item.key === 'account.profile')) {
        const about = hits({
          key: 'device.updates',
          label: t('Updates'),
          icon: Info,
          rows: [t('Version')],
        })
        if (about) items.push(about)
      }
      return { title: group.title, items }
    })
    .filter((group) => group.items.length > 0)
}
