import { ChevronDown } from 'lucide-react'

import { t } from '../../i18n'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'

import { rank, statusTone, workStatusNames } from './linkedWorkModel'

import type { Work } from './linkedWorkModel'
import type { useLinkedWork } from './useLinkedWork'

export function ChatWorkMenu({
  linked: { work: rows, earlier },
  current,
  title,
  onOpen,
}: {
  linked: Pick<ReturnType<typeof useLinkedWork>, 'work' | 'earlier'>
  current: Work
  title: string
  onOpen: (id: string) => void
}) {
  return (
    <Menu>
      <MenuTrigger
        className="titlebar-no-drag -mx-1 inline-flex h-6 min-w-0 max-w-full items-center gap-1 self-start rounded-md px-1 hover:bg-state-hover aria-expanded:bg-state-selected focus-visible:ring-2 focus-visible:ring-line-focus @[520px]/task-title:self-center"
        aria-label={`${t('Linked tasks')} · ${title}`}
        title={title}
      >
        <span className="truncate">{title}</span>
        <ChevronDown aria-hidden size={14} className="shrink-0 text-secondary" />
      </MenuTrigger>
      <MenuContent align="start" className="w-[min(21rem,90vw)]">
        {rows
          .filter((row) => row.sourceId === current.sourceId)
          .toSorted((a, b) => rank(a) - rank(b))
          .map((row) => (
            <MenuItem
              key={row.sessionId}
              selected={row.sessionId === current.sessionId}
              onClick={
                row.sessionId === current.sessionId ? undefined : () => onOpen(row.sessionId)
              }
              title={row.title}
            >
              <span className="flex w-full min-w-0 flex-col items-start">
                <span className="line-clamp-2 break-words text-main">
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
