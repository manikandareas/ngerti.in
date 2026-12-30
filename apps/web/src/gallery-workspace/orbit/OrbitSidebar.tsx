import clsx from 'clsx'
import { Folder, PanelLeftClose, Plus, Search, UsersRound } from 'lucide-react'

import { Tooltip } from '../../components/ui/tooltip'
import { sidebarWidth } from '../options'
import { group } from '../sample'

import { orbitBots } from './data'
import { OrbitFace } from './OrbitFace'
import { OrbitFooter } from './OrbitFooter'

import type { projects } from './data'

type Props = {
  mode: 'flow' | 'code'
  page: 'home' | 'chats'
  selected: string
  open: (value: string) => void
  answer: string
  repositories: typeof projects
  previews: (typeof group)[]
}

const action =
  'grid size-9 cursor-pointer place-items-center rounded-full border border-line-control/80 bg-state-hover text-primary hover:bg-state-selected focus-visible:ring-2 focus-visible:ring-line-focus'
const item =
  'flex w-full cursor-pointer items-center gap-3 rounded-xl py-2 text-left hover:bg-state-hover aria-[current=page]:bg-state-selected focus-visible:ring-2 focus-visible:ring-line-focus'
const header = [
  { id: 'search', label: 'Cari', icon: Search },
  { id: 'create', label: 'Tambah Bot atau grup', icon: Plus },
]

export function OrbitSidebar(props: Props) {
  const { mode, open, selected, repositories, page, answer } = props
  const code = mode === 'code'

  return (
    <aside
      aria-label="Sidebar"
      style={{ width: sidebarWidth('j') }}
      className="flex h-full shrink-0 flex-col overflow-y-auto overscroll-contain px-3 pb-3 pt-4 text-primary"
    >
      <header className="group mb-4 flex shrink-0 items-center gap-2 px-1">
        <nav aria-label="Mode ruang kerja" className="flex items-center gap-3">
          {(['flow', 'code'] as const).map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={mode === key}
              className="h-9 cursor-pointer rounded-md text-[19px] font-semibold tracking-tight text-tertiary hover:text-secondary focus-visible:ring-2 focus-visible:ring-line-focus aria-pressed:text-primary"
              onClick={() => open(key)}
            >
              {key === 'flow' ? 'Flow' : 'Code'}
            </button>
          ))}
        </nav>
        <button
          type="button"
          aria-label="Tutup sidebar"
          title="Tutup sidebar"
          className="ml-auto grid size-7 place-items-center rounded-md text-secondary opacity-0 hover:bg-state-hover focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-line-focus group-hover:opacity-100"
          onClick={() => open('collapse')}
        >
          <PanelLeftClose size={15} />
        </button>
        {header.map(({ id, label, icon: Icon }) => {
          const title = code && id === 'create' ? 'Tambah proyek' : label

          return (
            <Tooltip
              key={id}
              content={title}
              delay={150}
              side="bottom"
              trigger={
                <button
                  type="button"
                  aria-label={title}
                  className={action}
                  onClick={() => open(id)}
                />
              }
            >
              <Icon aria-hidden size={id === 'search' ? 19 : 21} strokeWidth={1.75} />
            </Tooltip>
          )
        })}
      </header>
      <div className="grow shrink-0">
        {code ? (
          <nav aria-label="Proyek" className="space-y-1">
            {repositories.map(({ id, name }) => (
              <button
                key={id}
                type="button"
                className={clsx(item, 'px-2.5 text-sm font-medium')}
                onClick={() => open(id)}
                aria-current={selected === id ? 'page' : undefined}
              >
                <Folder size={17} className="shrink-0 text-secondary" />
                <span className="truncate">{name}</span>
              </button>
            ))}
          </nav>
        ) : (
          <Conversations {...props} />
        )}
      </div>
      <OrbitFooter selected={code ? '' : page} open={open} unread={!answer} />
    </aside>
  )
}

function Conversations({ page, open, selected, previews }: Props) {
  const all = page === 'chats'
  const recent = all
    ? [...previews].sort((a, b) => a.minutes - b.minutes)
    : previews.slice(3).filter((entry) => entry.id !== group.id)

  return (
    <>
      {!all && (
        <nav className="mb-3 grid grid-cols-3 gap-1" aria-label="Bot disematkan">
          {orbitBots.slice(0, 3).map(({ id, name }) => (
            <button
              key={id}
              type="button"
              aria-current={selected === id ? 'page' : undefined}
              className="flex min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[13px] px-1 pb-1.5 pt-2 text-[12.5px] font-medium hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus aria-[current=page]:bg-state-selected"
              onClick={() => open(id)}
            >
              <OrbitFace id={id} size={60} />
              <span className="max-w-full truncate">{name}</span>
            </button>
          ))}
        </nav>
      )}
      <nav aria-label={all ? 'Obrolan terbaru' : 'Bot lainnya'}>
        {recent.map(({ id, name, message }) => (
          <button
            type="button"
            key={id}
            aria-current={selected === id ? 'page' : undefined}
            className={clsx(item, 'px-2')}
            onClick={() => open(id)}
          >
            {id === group.id ? (
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-avatar-lilac text-onattention">
                <UsersRound size={20} />
              </span>
            ) : (
              <OrbitFace id={id} size={40} />
            )}
            <span className="min-w-0 flex-1 space-y-0.5">
              <span className="block truncate text-sm font-medium">{name}</span>
              <span className="block truncate text-[13px] leading-[18px] text-tertiary">
                {message}
              </span>
            </span>
          </button>
        ))}
      </nav>
    </>
  )
}
