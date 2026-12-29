import { ChevronDown, Layers2 } from 'lucide-react'

import { t } from '../../i18n'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'

import { active, needsYou, rank, statusTone, workStatusNames } from './linkedWorkModel'

import type { useLinkedWork } from './useLinkedWork'

export function ChatWorkMenu({
  linked: { work: rows, earlier },
  onOpen,
}: {
  linked: Pick<ReturnType<typeof useLinkedWork>, 'work' | 'earlier'>
  onOpen: (id: string) => void
}) {
  const working = rows.filter((row) => active.has(row.status)).length
  const needs = rows.filter(needsYou).length
  const label =
    [
      working ? t('{count} working', { count: working }) : '',
      needs ? `${t('Needs input')} · ${String(needs)}` : '',
    ]
      .filter(Boolean)
      .join(' · ') || `${t('Tasks')} · ${String(rows.length)}${earlier ? '+' : ''}`

  return (
    <Menu>
      <MenuTrigger
        className="titlebar-no-drag inline-flex h-7 min-w-0 max-w-60 items-center gap-1.5 rounded-full bg-state-hover px-2.5 text-xs text-secondary hover:bg-state-selected focus-visible:ring-2 focus-visible:ring-line-focus"
        aria-label={`${t('Linked tasks')} · ${label}`}
        title={label}
      >
        <Layers2
          size={14}
          className={needs ? 'shrink-0 text-warning' : 'shrink-0 text-secondary'}
        />
        <span className="truncate">{label}</span>
        <ChevronDown size={12} className="shrink-0" />
      </MenuTrigger>
      <MenuContent align="start" className="w-[min(21rem,90vw)]">
        {rows
          .toSorted((a, b) => rank(a) - rank(b))
          .map((row) => (
            <MenuItem
              key={`${row.sourceId}/${row.sessionId}`}
              onClick={() => onOpen(row.sessionId)}
            >
              <span className="flex w-full min-w-0 flex-col items-start">
                <span className="max-w-full truncate text-main">
                  {row.title || t('Untitled task')}
                </span>
                <span className={`text-xs ${statusTone[row.status]}`}>
                  {workStatusNames[row.status]}
                </span>
              </span>
            </MenuItem>
          ))}
        {earlier && (
          <MenuItem closeOnClick={false} disabled={earlier.disabled} onClick={earlier.load}>
            {earlier.label}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  )
}
