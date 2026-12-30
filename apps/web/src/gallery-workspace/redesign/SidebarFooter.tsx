import clsx from 'clsx'
import { ChevronDown, Settings } from 'lucide-react'

import { Tooltip } from '../../components/ui/tooltip'
import { ink, isMinimal } from '../options'
import { user } from '../sample'

import { Garden } from './Garden'
import { GardenIcon, Portrait } from './GardenIcon'
import { MinimalFooter } from './MinimalFooter'
import { shortcuts } from './shortcuts'

import type { Actions } from './shared'
import type { GardenDesign, SidebarDesign } from '../options'

const focus =
  'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-focus'
const accountAction = clsx(focus, 'rounded-xl hover:bg-state-hover active:bg-state-selected')

type Props = Pick<Actions, 'open'> & { design: GardenDesign }

export function SidebarFooter({
  design,
  open,
  dark = ink,
}: Pick<Actions, 'open'> & { design: SidebarDesign; dark?: boolean }) {
  if (isMinimal(design)) return <MinimalFooter design={design} open={open} />

  const compact = design === 'b'
  const actions = <Shortcuts design={design} open={open} />

  return (
    <Garden design={design} dark={dark}>
      {!compact && actions}
      <div
        className={clsx(
          'relative flex w-full items-center gap-1 px-2',
          design === 'a' || design === 'e' ? 'mb-6' : 'mb-1.5',
          compact && 'justify-between',
          design === 'd' && 'justify-center',
          design === 'e' && 'pl-[76px]',
        )}
      >
        <Profile design={design} open={open} />
        {compact && actions}
        <Tooltip
          content="Pengaturan"
          delay={180}
          trigger={
            <button
              type="button"
              aria-label="Pengaturan"
              onClick={() => open('settings')}
              className={clsx(
                accountAction,
                'grid size-9 shrink-0 place-items-center text-primary/75 hover:text-primary',
                design === 'd' && 'absolute bottom-0 right-2',
              )}
            />
          }
        >
          <Settings size={16} strokeWidth={1.8} aria-hidden />
        </Tooltip>
      </div>
    </Garden>
  )
}

function Profile({ design, open }: Props) {
  const centered = design === 'd'
  const portrait = <Portrait size={centered ? 36 : 28} />
  const props = {
    'aria-label': user.name,
    onClick: () => open('profile'),
  }

  if (design === 'b')
    return (
      <Tooltip
        content={user.name}
        delay={180}
        trigger={
          <button
            type="button"
            {...props}
            className={clsx(accountAction, 'grid size-9 place-items-center')}
          />
        }
      >
        {portrait}
      </Tooltip>
    )

  return (
    <button
      type="button"
      {...props}
      className={clsx(
        accountAction,
        'flex min-w-0 items-center text-[13px] font-medium',
        centered
          ? 'max-w-[65%] flex-col justify-center gap-1 px-2 py-1'
          : 'h-9 flex-1 gap-2 px-1.5',
        design === 'a' && 'mr-auto max-w-[144px]',
      )}
    >
      {portrait}
      <span className="flex min-w-0 max-w-full items-center gap-1.5">
        <span className="truncate">{user.name}</span>
        <ChevronDown size={12} className="shrink-0 text-primary/60" aria-hidden />
      </span>
    </button>
  )
}

function Shortcuts({ design, open }: Props) {
  const pixels = design === 'b' || design === 'c' || design === 'f'
  const round = design === 'b' || design === 'd'
  const sizes = {
    a: 'size-[34px]',
    b: 'size-[34px]',
    c: 'h-9 w-11',
    d: 'size-[38px]',
    e: 'size-[38px]',
    f: 'size-[38px]',
  }

  return (
    <nav
      aria-label="Pintasan ruang kerja"
      className={clsx(
        'garden-shortcuts flex items-center justify-center gap-2.5',
        design !== 'b' && 'absolute inset-x-0 top-1',
        design === 'e' && 'ml-[66px]',
        design === 'a' && 'px-3',
      )}
    >
      {design === 'a' && (
        <span className="mr-auto text-xs font-medium text-secondary">Pintasan</span>
      )}
      {shortcuts.map(({ id, label }) => (
        <Tooltip
          key={id}
          content={label}
          delay={140}
          trigger={
            <button
              type="button"
              aria-label={label}
              onClick={() => open(id)}
              className={clsx(
                'garden-key grid shrink-0 cursor-pointer place-items-center',
                round ? 'rounded-full' : 'rounded-[11px]',
                sizes[design],
              )}
            />
          }
        >
          <GardenIcon name={id} pixel={pixels} />
        </Tooltip>
      ))}
    </nav>
  )
}
