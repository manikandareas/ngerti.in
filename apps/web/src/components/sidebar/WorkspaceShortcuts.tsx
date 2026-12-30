import { Columns3, Inbox, MessagesSquare } from 'lucide-react'

import { t } from '../../i18n'
import { Tooltip } from '../ui/tooltip'

import type { MouseEvent } from 'react'

const shortcuts = [
  { key: 'team.chats', label: t('Chat'), icon: MessagesSquare },
  { key: 'team.inbox', label: t('Inbox'), icon: Inbox },
  { key: 'team.board', label: t('Board'), icon: Columns3 },
] as const

type Props = {
  active: string
  onSelect: (key: string, event: MouseEvent<HTMLButtonElement>) => void
}

export function WorkspaceShortcuts({
  active,
  onSelect,
  inboxCount,
}: Props & { inboxCount: number }) {
  return (
    <nav
      aria-label={t('Workspace')}
      className="titlebar-no-drag flex shrink-0 items-center justify-center gap-2 pt-4"
    >
      {shortcuts.map(({ key, label, icon: Icon }) => {
        const count = key === 'team.inbox' ? inboxCount : 0

        return (
          <Tooltip
            key={key}
            delay={140}
            content={count ? `${label} (${String(count)})` : label}
            trigger={
              <button
                type="button"
                aria-label={label}
                aria-description={count ? String(count) : undefined}
                aria-current={active === key ? 'page' : undefined}
                onClick={(event) => onSelect(key, event)}
                className="relative grid size-9 cursor-pointer place-items-center rounded-[11px] text-secondary motion-safe:transition-colors hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus aria-[current=page]:bg-state-selected aria-[current=page]:text-primary"
              />
            }
          >
            <Icon size={18} strokeWidth={1.75} aria-hidden />
            {count > 0 && (
              <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-accent-primary ring-2 ring-[rgb(var(--sidebar-background))]" />
            )}
          </Tooltip>
        )
      })}
    </nav>
  )
}

export function SidebarMarketplace({ active, onSelect }: Props) {
  return (
    <button
      type="button"
      aria-current={
        active === 'team.integrations' || active === 'team.accounts' ? 'page' : undefined
      }
      onClick={(event) => onSelect('team.integrations', event)}
      className="titlebar-no-drag flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-between gap-1 rounded-full border border-line-control bg-surface-sheet pl-4 pr-3 text-sm font-medium tracking-tight text-primary shadow-sm motion-safe:transition-colors hover:border-line-active focus-visible:ring-2 focus-visible:ring-line-focus aria-[current=page]:border-line-active aria-[current=page]:bg-state-selected"
    >
      <span className="truncate">{t('Marketplace')}</span>
      <span className="flex shrink-0 -space-x-1.5" aria-hidden>
        {['/google-drive.svg', '/github-light.svg', '/notion-light.svg'].map((logo) => (
          <img
            key={logo}
            alt=""
            width="23"
            height="23"
            src={logo}
            className="size-[23px] rounded-[7px] border border-black/10 bg-white p-[3px]"
          />
        ))}
      </span>
    </button>
  )
}
