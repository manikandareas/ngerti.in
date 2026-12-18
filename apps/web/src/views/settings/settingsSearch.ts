import { Info, SlidersHorizontal } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { SettingsNavGroup, SettingsNavItem } from './settingsNav.ts'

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
        if (groups.some((g) => g.items.some((i) => i.key === 'workspace.general'))) {
          const marketplace = hits({
            key: 'marketplace',
            label: t('Marketplace'),
            icon: SlidersHorizontal,
            rows: [
              t('Personal credentials'),
              'GitHub',
              'Linear',
              'Gmail',
              'Google Drive',
              'Google Calendar',
              'Composio',
              t('Custom MCP'),
            ],
          })

          if (marketplace) items.push(marketplace)
        }
      }

      return { title: group.title, items }
    })
    .filter((group) => group.items.length > 0)
}
