import clsx from 'clsx'
import {
  ChevronDown,
  ChevronRight,
  CodeXml,
  Columns3,
  Settings,
  Settings2,
  Store,
} from 'lucide-react'

import { Tooltip } from '../../components/ui/tooltip'
import { user } from '../sample'

import { PrismIcon } from './PrismIcon'
import { shortcuts } from './shortcuts'

import type { Actions } from './shared'
import type { MinimalDesign } from '../options'

type Props = Pick<Actions, 'open'> & { design: MinimalDesign }

const names = user.name.split(' ')
const initials = names
  .map((part) => part[0])
  .join('')
  .slice(0, 2)
const symbols = { boards: Columns3, code: CodeXml, integrations: Store }
const interactive =
  'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-focus motion-safe:transition-colors motion-safe:duration-[var(--duration-quick)]'
const ghost = clsx(interactive, 'rounded-xl hover:bg-state-hover active:bg-state-selected')
const avatarStyle = {
  g: 'bg-avatar-slate',
  h: 'bg-gradient-to-br from-avatar-sky via-avatar-lilac to-avatar-rose',
  i: 'bg-gradient-to-br from-avatar-sand to-avatar-peach',
}

export function MinimalFooter({ design, open }: Props) {
  const compact = design === 'i'
  const settings = compact ? <Settings2 size={17} /> : <Settings size={16} strokeWidth={1.8} />
  const menu = <ShortcutMenu design={design} open={open} />

  return (
    <footer data-minimal={design} className="w-full shrink-0 text-primary">
      {!compact && menu}
      <div
        className={clsx(
          'flex items-center justify-between border-t border-line-control/70 pt-2',
          compact ? 'gap-1' : 'gap-2 pr-0.5',
        )}
      >
        <button
          type="button"
          aria-label={user.name}
          onClick={() => open('profile')}
          className={clsx(
            ghost,
            'flex h-10 min-w-0 flex-1 items-center text-[13px] font-medium',
            compact ? 'gap-2 pl-1 pr-0.5' : 'gap-2.5 px-2',
          )}
        >
          <span
            aria-hidden
            className={clsx(
              avatarStyle[design],
              'grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold tracking-tight text-onattention',
            )}
          >
            {initials}
          </span>
          <span className="truncate">{compact ? names[0] : user.name}</span>
          <ChevronDown aria-hidden size={13} className="-ml-1 shrink-0 text-tertiary" />
        </button>
        {compact && menu}
        <Tooltip
          content="Pengaturan"
          delay={150}
          trigger={
            <button
              type="button"
              aria-label="Pengaturan"
              onClick={() => open('settings')}
              className={clsx(
                ghost,
                'grid size-8 shrink-0 place-items-center text-secondary hover:text-primary',
              )}
            />
          }
        >
          {settings}
        </Tooltip>
      </div>
    </footer>
  )
}

const menuLayouts = {
  g: 'mb-1.5',
  h: 'mb-3 grid grid-cols-3',
  i: 'flex shrink-0 gap-1 pr-1',
}

function ShortcutMenu({ design, open }: Props) {
  return (
    <nav aria-label="Pintasan ruang kerja" className={menuLayouts[design]}>
      {shortcuts.map(({ id, label }) => {
        const Icon = symbols[id]
        const action = { type: 'button' as const, onClick: () => open(id) }

        if (design === 'i')
          return (
            <Tooltip
              key={id}
              content={label}
              delay={150}
              trigger={
                <button
                  {...action}
                  aria-label={label}
                  className={clsx(
                    interactive,
                    'grid size-8 place-items-center rounded-[10px] border border-line-control/80 bg-surface-raised text-secondary shadow-sm hover:border-line-active hover:text-primary active:bg-state-selected',
                  )}
                />
              }
            >
              <Icon size={16} strokeWidth={1.8} aria-hidden />
            </Tooltip>
          )

        if (design === 'h')
          return (
            <button
              {...action}
              key={id}
              className={clsx(
                ghost,
                'group flex flex-col items-center gap-1 py-1.5 text-[11.5px] font-medium text-secondary hover:text-primary',
              )}
            >
              <PrismIcon name={id} />
              {label}
            </button>
          )

        return (
          <button
            {...action}
            key={id}
            className={clsx(
              ghost,
              'group flex h-8 w-full items-center gap-3 px-2.5 text-left text-[13px] font-medium',
            )}
          >
            <Icon size={16} strokeWidth={1.8} className="text-secondary" aria-hidden />
            {label}
            <ChevronRight
              aria-hidden
              size={14}
              className="ml-auto text-tertiary opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
            />
          </button>
        )
      })}
    </nav>
  )
}

export function StudioMark({ design }: { design: MinimalDesign }) {
  const style = {
    g: 'bg-action-primary text-inverse',
    h: 'bg-gradient-to-br from-[#9c83fa] to-[#5553cf] text-white',
    i: 'bg-accent-primary text-onattention',
  }

  return (
    <span className={clsx('grid size-6 shrink-0 place-items-center rounded-[7px]', style[design])}>
      <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden>
        <path d="M17 3H8.2a4.4 4.4 0 0 0 0 8.8h3.6a.95.95 0 0 1 0 1.9H5.5L2.8 17h9a4.35 4.35 0 0 0 0-8.7H8.2a1 1 0 1 1 0-2h6.1z" />
      </svg>
    </span>
  )
}
