import { FolderGit2, UserRound } from 'lucide-react'

import { t } from '../../i18n'

import { BotFace, CategoryIcon, PriorityBars } from './icons'
import { PRIORITY_OPTIONS } from './types'

import type { PropertyOption } from './PropertyMenu'
import type { BoardBotOption, BoardColumnItem, BoardProjectOption } from './types'

const ICON = 'h-3.5 w-3.5'

export function statusOptions(columns: BoardColumnItem[]): PropertyOption[] {
  return columns.map((c) => ({
    value: c.id,
    label: c.name,
    icon: <CategoryIcon category={c.category} />,
  }))
}

export function priorityOptions(): PropertyOption[] {
  return PRIORITY_OPTIONS.map((p) => ({
    value: p.value,
    label: t(p.label),
    icon: <PriorityBars priority={p.value} />,
  }))
}

export function botOptions(
  bots: BoardBotOption[],
  empty: string,
  exclude?: string | null,
): PropertyOption[] {
  return [
    { value: '', label: empty, icon: <UserRound className={ICON} /> },
    ...bots
      .filter((b) => b.id !== exclude)
      .map((b) => ({
        value: b.id,
        label: b.name,
        icon: <BotFace id={b.id} name={b.name} bots={bots} size="xs" />,
      })),
  ]
}

export function projectOptions(projects: BoardProjectOption[]): PropertyOption[] {
  return [
    { value: '', label: t('No project') },
    ...projects.map((p) => ({
      value: p.id,
      label: p.name,
      icon: <FolderGit2 className={ICON} />,
    })),
  ]
}
