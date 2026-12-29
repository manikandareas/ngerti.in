import clsx from 'clsx'
import { Columns3, Inbox, MessagesSquare } from 'lucide-react'

import { Tooltip } from '../../components/ui/tooltip'
import { ink } from '../options'
import { Portrait } from '../redesign/GardenIcon'
import { user } from '../sample'

import { apps, shortcutLabels } from './data'

type Props = {
  open: (value: string) => void
  selected: string
  unread: boolean
}

const controls = [
  { id: 'chats', icon: MessagesSquare },
  { id: 'inbox', icon: Inbox },
  { id: 'boards', icon: Columns3 },
] as const

export function OrbitFooter({ open, selected, unread }: Props) {
  return (
    <footer className="flex w-full shrink-0 flex-col gap-2.5 px-1.5 pb-0.5 pt-4">
      <nav className="flex items-center justify-center gap-2" aria-label="Pintasan ruang kerja">
        {controls.map(({ id, icon: Icon }) => (
          <Tooltip
            key={id}
            delay={140}
            content={shortcutLabels[id]}
            trigger={
              <button
                aria-label={shortcutLabels[id]}
                aria-pressed={id === 'chats' ? selected === id : undefined}
                type="button"
                onClick={() => open(id)}
                className="relative grid size-9 cursor-pointer place-items-center rounded-[11px] text-secondary hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus aria-pressed:bg-state-selected aria-pressed:text-primary"
              />
            }
          >
            <Icon size={18} strokeWidth={1.75} aria-hidden />
            {id === 'inbox' && unread && (
              <span
                className={clsx(
                  'absolute right-1.5 top-1.5 size-1.5 rounded-full bg-accent-primary ring-2',
                  ink ? 'ring-surface-sunken' : 'ring-surface-canvas',
                )}
                aria-label="Perlu jawaban"
              />
            )}
          </Tooltip>
        ))}
      </nav>
      <div className="flex items-center gap-2.5">
        <Tooltip
          content={user.name}
          delay={140}
          trigger={
            <button
              type="button"
              aria-label={user.name}
              onClick={() => open('profile')}
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
            />
          }
        >
          <Portrait size={30} />
        </Tooltip>
        <button
          type="button"
          onClick={() => open('integrations')}
          className="flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-between gap-1 rounded-full border border-line-control bg-surface-sheet pl-4 pr-3 text-sm font-medium tracking-tight shadow-sm hover:border-line-active focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          Marketplace
          <span className="flex -space-x-1.5" aria-hidden>
            {apps.map(({ logo }) => (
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
      </div>
    </footer>
  )
}
