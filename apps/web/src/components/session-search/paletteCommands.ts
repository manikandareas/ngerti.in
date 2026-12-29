import { ArrowLeftRight, Keyboard, PanelLeft, Settings, SquarePen, Users } from 'lucide-react'

import { t } from '../../i18n/index.ts'
import { launcherMatchRank } from '../../lib/launcherMatch.ts'
import { SHORTCUT_GROUPS } from '../../lib/shortcutsCatalog.ts'
import {
  ARCHIVED_CHATS_NAV_ITEM,
  CONNECTORS_NAV_ITEM,
  TEAM_SETTINGS_PAGE_NAV_ITEMS,
  TEAM_WORKSPACE_NAV_ITEMS,
} from '../../lib/teamOverviewNav.ts'

import type { AppShortcutAction } from '../../api/window-shell'
import type { ComponentType } from 'react'

export type PaletteAction = Extract<
  AppShortcutAction,
  'new-chat' | 'toggle-sidebar' | 'open-settings' | 'open-team-settings' | 'shortcuts-help'
>

/** A page (its sidebar nav key) or an app action the ⌘K dialog can run. */
export type PaletteCommand = {
  id: string
  label: string
  group: 'Go to' | 'Actions'
  icon: ComponentType<{ size: number }>
  combo?: string
}

const ACTIONS: { id: PaletteAction; label: string; icon: ComponentType<{ size: number }> }[] = [
  { id: 'new-chat', label: t('Message a Bot'), icon: SquarePen },
  { id: 'toggle-sidebar', label: t('Toggle sidebar'), icon: PanelLeft },
  { id: 'open-settings', label: t('User settings'), icon: Settings },
  { id: 'open-team-settings', label: t('Team settings'), icon: Users },
  { id: 'shortcuts-help', label: t('Keyboard shortcuts'), icon: Keyboard },
]

const comboFor = (label: string) =>
  SHORTCUT_GROUPS.flatMap((group) => group.entries).find((entry) => entry.label === label)
    ?.combos[0]

export const PALETTE_COMMANDS: PaletteCommand[] = [
  ...[
    CONNECTORS_NAV_ITEM,
    ...TEAM_WORKSPACE_NAV_ITEMS,
    ...TEAM_SETTINGS_PAGE_NAV_ITEMS,
    ARCHIVED_CHATS_NAV_ITEM,
  ].map((item) => ({
    id: item.key,
    label: item.label,
    group: 'Go to' as const,
    icon: item.icon,
  })),
  ...ACTIONS.map((action) => ({
    ...action,
    group: 'Actions' as const,
    combo: comboFor(action.label),
  })),
]

/** The palette id that switches to a team; usePaletteCommand reads it back. */
export const SWITCH_TEAM_PREFIX = 'switch-team:'

/** Keep Flow recents first. A focused checkout also offers its navigation shortcuts. */
export function matchPaletteCommands(
  query: string,
  otherTeams: { id: string; name: string }[] = [],
  code: PaletteCommand[] = [],
  suggestProjectSearch = false,
  codeMode = false,
): PaletteCommand[] {
  const text = query.trim()

  if (!text)
    return code.filter(({ id }) => ['code.launcher', 'code.files', 'code.search'].includes(id))
  const teamCommands = otherTeams.map((team) => ({
    id: `${SWITCH_TEAM_PREFIX}${team.id}`,
    label: t('Switch to {team}', { team: team.name }),
    group: 'Actions' as const,
    icon: ArrowLeftRight,
  }))

  const commands = codeMode
    ? PALETTE_COMMANDS.map((item) => item.id === 'new-chat' ? { ...item, label: t('New task') } : item)
    : PALETTE_COMMANDS
  const matches = [...commands, ...code, ...teamCommands]
    .map((command) => ({
      command,
      rank:
        launcherMatchRank(command.label, query) ??
        (command.id.startsWith('code.') ? launcherMatchRank(command.id, query) : null),
    }))
    .filter((match): match is { command: PaletteCommand; rank: number } => match.rank !== null)
    .sort((a, b) => a.rank - b.rank)
    .map(({ command }) => command)

  if (matches.length || !suggestProjectSearch || text.length > 200) return matches
  const search = code.find(({ id }) => id === 'code.search')

  return search
    ? [
        {
          ...search,
          id: 'code.searchText',
          label: t('Search project for “{query}”', { query: text }),
          combo: undefined,
        },
      ]
    : []
}
