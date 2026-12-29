import {
  ChevronDown,
  House,
  Inbox,
  PanelLeft,
  Plus,
  Search,
  SquarePen,
  UsersRound,
} from 'lucide-react'
import { useState } from 'react'

import { isMinimal, sidebarWidth } from '../options'
import { bots, group, studio, tasks } from '../sample'

import { Mark } from './Garden'
import { StudioMark } from './MinimalFooter'
import { Face, subtle, TaskMark } from './shared'
import { SidebarFooter } from './SidebarFooter'

import type { Actions } from './shared'
import type { SidebarDesign } from '../options'

type Props = Pick<Actions, 'open' | 'answer'> & { design: SidebarDesign; collapse: () => void }
const button =
  'flex w-full items-center gap-3 rounded-xl px-2.5 text-left text-[13px] font-medium hover:bg-state-hover'
const badge =
  'ml-auto grid size-[19px] place-items-center rounded-full bg-accent-primary text-[11px] font-semibold leading-none text-onattention'

export function Side({ design, open, collapse, answer }: Props) {
  return (
    <aside
      aria-label="Sidebar"
      style={{ width: sidebarWidth(design) }}
      className="flex h-full shrink-0 flex-col overflow-y-auto overscroll-contain bg-surface-canvas px-3 pb-3 pt-3.5 text-primary [@media(max-height:654px)]:py-2"
    >
      <header className="mb-4 [@media(max-height:670px)]:mb-2 flex shrink-0 items-center gap-0.5">
        <button
          className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-xl pl-2 pr-1 text-sm font-semibold hover:bg-state-hover"
          onClick={() => open('account')}
        >
          {isMinimal(design) ? <StudioMark design={design} /> : <Mark />}
          <span className="truncate">{studio}</span>
          <ChevronDown size={13} className="shrink-0 text-tertiary" />
        </button>
        <button title="Cari" className={subtle} onClick={() => open('search')}>
          <Search size={16} />
        </button>
        <button title="Tutup sidebar" className={subtle} onClick={collapse}>
          <PanelLeft size={16} />
        </button>
      </header>

      <nav className="mb-4 shrink-0 space-y-1 [@media(max-height:670px)]:mb-2">
        <button
          aria-current="page"
          className={`${button} h-9 bg-state-selected`}
          onClick={() => open('home')}
        >
          <House size={16} strokeWidth={1.8} />
          Beranda
        </button>
        <button className={`${button} h-9`} onClick={() => open('inbox')}>
          <Inbox size={16} strokeWidth={1.8} />
          Kotak masuk
          {!answer && <span className={badge}>1</span>}
        </button>
        <button className={`${button} h-9`} onClick={() => open('new')}>
          <SquarePen size={16} />
          Tugas baru
        </button>
      </nav>
      <SidebarLists open={open} />
      <SidebarFooter design={design} open={open} />
    </aside>
  )
}

const chats = [
  ...bots.map((bot) => ({ ...bot, icon: <Face bot={bot} size={32} /> })),
  { ...group, icon: <UsersRound size={17} /> },
].sort((a, b) => a.minutes - b.minutes)

const work = tasks.map((task) => ({
  id: task.id,
  name: task.title,
  icon: <TaskMark running={task.running} />,
}))
const tabs = { Obrolan: chats, Tugas: work }

function SidebarLists({ open }: Pick<Props, 'open'>) {
  const [selected, select] = useState<keyof typeof tabs>('Obrolan')

  return (
    <section className="grow shrink-0 border-t border-line-control/60 pb-4 pt-2">
      <div className="mb-2 flex items-center gap-1" role="group" aria-label="Daftar sidebar">
        {(['Obrolan', 'Tugas'] as const).map((label) => (
          <button
            key={label}
            aria-pressed={selected === label}
            onClick={() => select(label)}
            className="rounded-lg px-2.5 py-1.5 text-[13px] text-tertiary hover:bg-state-hover aria-pressed:bg-state-selected aria-pressed:font-medium aria-pressed:text-primary"
          >
            {label}
          </button>
        ))}
        {selected === 'Obrolan' && (
          <button
            title="Tambah Bot atau grup"
            className={`${subtle} ml-auto`}
            onClick={() => open('create')}
          >
            <Plus size={15} />
          </button>
        )}
      </div>
      <ul aria-label={selected}>
        {tabs[selected].map((item) => (
          <li key={item.id}>
            <button className={`${button} h-10`} title={item.name} onClick={() => open(item.id)}>
              <span className="grid size-7 shrink-0 place-items-center text-secondary">
                {item.icon}
              </span>
              <span className="truncate">{item.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
