import {
  Archive,
  Brain,
  ChartNoAxesCombined,
  CircleUserRound,
  Download,
  FileText,
  CodeXml,
  KeyRound,
  Monitor,
  NotebookPen,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  Sparkles,
  SunMedium,
  UserLock,
  Users,
} from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { LucideIcon } from 'lucide-react'

export type SettingsNavItem = {
  key: string
  label: string
  icon: LucideIcon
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
}

export const USER_SETTINGS_DEFAULT_SECTION = 'account.profile'
export const TEAM_SETTINGS_DEFAULT_SECTION = 'workspace.general'
export const MY_PREFERENCES_DEFAULT_SECTION = 'preferences.instructions'

/** Sections merged into another page; old links and shortcuts land on the page that holds them. */
const SECTION_ALIASES: Partial<Record<string, string>> = {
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

const PREFERENCES: SettingsNavGroup = {
  title: t('Preferences'),
  items: [
    {
      key: 'device.appearance',
      label: t('Appearance'),
      icon: SunMedium,
      rows: [t('Theme'), t('Language'), t('App icon')],
    },
    {
      key: 'preferences.code',
      label: 'Code',
      icon: CodeXml,
      rows: [
        t('Send message'),
        t('Working tasks'),
        t('Activity'),
        t('Keyboard shortcuts'),
        t('Notifications'),
        t('Project defaults'),
        t('Automatic task titles'),
        t('Text suggestions'),
        t('Voice input'),
        t('Prompt link previews'),
        t('Read selection aloud'),
        t('Favorite models'),
        t('Confirm before discarding a draft'),
      ],
    },
    {
      key: 'preferences.instructions',
      label: t('Personal instructions'),
      icon: NotebookPen,
    },
    { key: 'preferences.localSetup', label: t('Sync my setup'), icon: RefreshCw },
  ],
}

const ACCOUNT: SettingsNavGroup = {
  title: t('Account'),
  items: [
    {
      key: 'account.profile',
      label: t('Profile'),
      icon: CircleUserRound,
      rows: [t('Profile picture'), t('Name'), t('Username'), t('Email'), t('Log out')],
    },
    {
      key: 'account.security',
      label: t('Security & access'),
      icon: UserLock,
      rows: [t('Signed-in devices'), t('Two-factor authentication'), t('Passkeys')],
    },
    { key: 'account.personalCredentials', label: t('Personal credentials'), icon: KeyRound },
  ],
}

const THIS_DEVICE: SettingsNavGroup = {
  title: t('This device'),
  items: [
    {
      key: 'device.updates',
      label: t('Updates'),
      icon: Download,
      rows: [t('Install updates automatically')],
    },
    {
      key: 'device.privacy',
      label: t('Privacy'),
      icon: ShieldCheck,
      rows: [t('Send crash reports and usage data'), t('System notifications')],
    },
  ],
}

function agentsGroup(): SettingsNavGroup {
  return {
    title: t('Bots'),
    items: [
      {
        key: 'workspace.computers',
        label: t('Computers'),
        icon: Monitor,
        rows: [t('Plan & usage'), t('Personal computers'), t('This computer')],
      },
      {
        key: 'workspace.usage',
        label: t('Usage'),
        icon: ChartNoAxesCombined,
        rows: [t('Cost'), t('Tokens'), t('Limits'), t('Token usage')],
      },
      { key: 'workspace.skills', label: t('Skills'), icon: Sparkles },
      { key: 'workspace.memories', label: t('Memories'), icon: Brain },
      { key: 'workspace.instructions', label: t('Team instructions'), icon: FileText },
      { key: 'workspace.archived', label: t('Archived'), icon: Archive },
    ],
  }
}

function administrationGroup(isAdmin: boolean): SettingsNavGroup {
  const items: SettingsNavItem[] = [
    {
      key: 'workspace.general',
      label: t('General'),
      icon: Settings,
      rows: [
        t('Workspace icon'),
        t('Name'),
        t('Team ID'),
        t('Allowed email domains'),
        t('New connections'),
        t('Google OAuth client'),
        t('Data migration'),
        t('Leave workspace'),
        t('Delete workspace'),
      ],
    },
    { key: 'workspace.members', label: t('Members'), icon: Users },
  ]

  // Members cannot change providers or read the audit trail, so the pages are not offered.
  if (isAdmin) {
    items.push(
      {
        key: 'workspace.providers',
        label: t('AI Providers'),
        icon: KeyRound,
        rows: [t('API keys')],
      },
      { key: 'workspace.audit', label: t('Audit log'), icon: ScrollText },
    )
  }

  return { title: t('Administration'), items }
}

export function settingsNavGroups({ hasTeam, isAdmin }: SettingsAudience): SettingsNavGroup[] {
  return hasTeam
    ? [PREFERENCES, ACCOUNT, THIS_DEVICE, agentsGroup(), administrationGroup(isAdmin)]
    : [PREFERENCES, ACCOUNT, THIS_DEVICE]
}

/** Whether `section` is a page this audience can open; an aliased key counts as its page. */
export function isSettingsSectionVisible(groups: SettingsNavGroup[], section: string): boolean {
  const key = canonicalSection(section)

  return groups.some((group) => group.items.some((item) => item.key === key))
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
    const matchedRows = needle
      ? (item.rows ?? []).filter((row) => row.toLowerCase().includes(needle))
      : []
    const pageMatches = !needle || item.label.toLowerCase().includes(needle)

    return pageMatches || matchedRows.length > 0 ? { ...item, matchedRows } : null
  }

  return groups
    .map((group) => ({
      title: group.title,
      items: group.items.flatMap((item) => hits(item) ?? []),
    }))
    .filter((group) => group.items.length > 0)
}
