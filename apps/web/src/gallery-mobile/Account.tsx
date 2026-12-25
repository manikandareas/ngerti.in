// Everything that is set up once and visited now and then.
import {
  Bell,
  Brain,
  Files,
  Gauge,
  KeyRound,
  Monitor,
  Power,
  Search as SearchIcon,
  ShieldCheck,
  SquareTerminal,
  Store,
  Users,
} from 'lucide-react'
import { useState } from 'react'

import { AgentProviderIcon } from '../components/agent/panel/icons'
import { Avatar } from '../components/Avatar'
import { SkillIcon } from '../components/SkillIcon'

import { bots, computers } from './data'
import { BigButton, Face, Heading, Row } from './kit'
import { PageFrame } from './PageFrame'
import { Segmented } from './Segmented'
import { useApp } from './store'
import { codeTasks, market } from './workData'

import type { Page } from './store'
import type { LucideIcon } from 'lucide-react'

const menu: [title: string, rows: [LucideIcon, string, string, Page, string?][]][] = [
  [
    'Tempat kerja',
    [
      [Monitor, 'Komputer', '2 menyala, 1 tidur', 'computers'],
      [Store, 'Marketplace', 'Aplikasi, Skill, Template Bot', 'market'],
      [Files, 'File', '4 file baru minggu ini', 'list', 'files'],
      [KeyRound, 'Login & browser', '3 tersimpan', 'list', 'logins'],
    ],
  ],
  [
    'Kamu dan tim',
    [
      [Bell, 'Notifikasi', 'Izin dan kabar mendesak', 'list', 'notifications'],
      [Brain, 'Memori', '4 hal diingat', 'list', 'memory'],
      [Gauge, 'Pemakaian', '62% kuota tersisa', 'usage'],
      [Users, 'Anggota', '3 orang', 'list', 'members'],
      [ShieldCheck, 'Audit', 'Siapa mengizinkan apa', 'list', 'audit'],
    ],
  ],
]

export function Account() {
  const { push, setCover } = useApp()

  return (
    <PageFrame title="Akun">
      <div className="flex items-center gap-4 px-5 pt-3">
        <Avatar userId="andra" name="Andra" size={76} />
        <div>
          <p className="text-[24px] font-semibold tracking-[-0.012em] text-primary">Andra</p>
          <p className="text-[17px] text-tertiary">Admin di Studio Pagi</p>
        </div>
      </div>
      {menu.map(([title, rows]) => (
        <section key={title}>
          <Heading>{title}</Heading>
          {rows.map(([Icon, name, note, page, id]) => (
            <Row
              key={name}
              lead={
                <Icon size={23} strokeWidth={1.8} className="shrink-0 text-secondary" aria-hidden />
              }
              title={name}
              note={note}
              onClick={() => push(page, id)}
            />
          ))}
        </section>
      ))}
      <div className="px-5 pt-7">
        <BigButton tone="quiet" className="w-full" onClick={() => setCover('connect')}>
          Sambungkan server lain
        </BigButton>
      </div>
    </PageFrame>
  )
}

export function Computers() {
  const { awake, waking, wake, push } = useApp()

  return (
    <PageFrame title="Komputer">
      {computers.map((computer) => {
        const on = awake.includes(computer.id)

        return (
          <section key={computer.id} className="px-5 pb-7 pt-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[21px] font-semibold text-primary">{computer.name}</h2>
              <span className={on ? 'text-[15px] text-success' : 'text-[15px] text-tertiary'}>
                {on ? 'Menyala' : 'Tidur'}
              </span>
            </div>
            <p className="text-[15px] text-tertiary">
              {computer.kind}.{' '}
              {on && computer.cpu
                ? `CPU ${String(computer.cpu)}%, memori ${computer.memory}`
                : computer.memory}
            </p>
            <div className="mt-3 space-y-3">
              {computer.runtimes.map((runtime) => (
                <div
                  key={runtime.name}
                  className="flex items-center gap-3 text-[17px] text-primary"
                >
                  <AgentProviderIcon provider={runtime.provider} width={20} height={20} />
                  <span className="min-w-0 grow">
                    {runtime.name}
                    <span className="block text-[15px] text-tertiary">{runtime.state}</span>
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex gap-2.5">
              {on ? (
                <>
                  <BigButton
                    tone="quiet"
                    className="flex-1"
                    onClick={() => push('remote', computer.id)}
                  >
                    <Monitor size={19} aria-hidden /> Layar
                  </BigButton>
                  <BigButton
                    tone="quiet"
                    className="flex-1"
                    onClick={() => push('terminal', computer.id)}
                  >
                    <SquareTerminal size={19} aria-hidden /> Terminal
                  </BigButton>
                </>
              ) : (
                <BigButton
                  className="grow"
                  disabled={waking === computer.id}
                  onClick={() => wake(computer.id)}
                >
                  <Power size={19} aria-hidden />
                  {waking === computer.id ? 'Membangunkan…' : 'Bangunkan'}
                </BigButton>
              )}
            </div>
          </section>
        )
      })}
    </PageFrame>
  )
}

type Shelf = keyof typeof market
const shelves: [Shelf, string][] = [
  ['Aplikasi', 'Aplikasi'],
  ['Skill', 'Skill'],
  ['Template Bot', 'Template'],
]

export function Market() {
  const { push } = useApp()
  const [shelf, setShelf] = useState<Shelf>('Aplikasi')
  const [added, setAdded] = useState(() =>
    Object.values(market)
      .flat()
      .filter((item) => item.on)
      .map((item) => item.title),
  )

  return (
    <PageFrame title="Marketplace">
      <div className="pb-3 pt-2">
        <Segmented label="Jenis" options={shelves} value={shelf} onChange={setShelf} />
      </div>
      {market[shelf].map((item, i) => {
        const on = added.includes(item.title)

        return (
          <Row
            key={item.title}
            lead={
              shelf === 'Template Bot' ? (
                <Face id={bots[i + 1].id} size={52} />
              ) : (
                <span className="grid size-[52px] shrink-0 place-items-center rounded-[14px] bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.08)]">
                  {item.logo ? <img src={item.logo} alt="" className="size-7" /> : <SkillIcon />}
                </span>
              )
            }
            title={item.title}
            note={item.note}
            end={
              <button
                type="button"
                onClick={() =>
                  shelf === 'Template Bot'
                    ? push('new-bot')
                    : setAdded((now) =>
                        on ? now.filter((name) => name !== item.title) : [...now, item.title],
                      )
                }
                className={`m-press min-h-11 shrink-0 rounded-full px-4 text-[15px] font-semibold ${on ? 'text-tertiary' : 'bg-surface-sunken text-primary'}`}
              >
                {on ? 'Terpasang' : shelf === 'Template Bot' ? 'Ajak' : 'Pasang'}
              </button>
            }
          />
        )
      })}
    </PageFrame>
  )
}

export function Search() {
  const { push } = useApp()
  const [query, setQuery] = useState('')
  const hit = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase())
  const pages = menu.flatMap(([, rows]) => rows).filter(([, name]) => hit(name))
  const found = bots.filter((bot) => hit(bot.name + bot.role))
  const tasks = codeTasks.filter((task) => hit(task.title + task.project))

  return (
    <PageFrame title="Cari">
      <label className="mx-5 mt-2 flex min-h-[50px] items-center gap-3 rounded-[16px] bg-surface-sunken px-4">
        <SearchIcon size={20} className="text-tertiary" aria-hidden />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Cari"
          placeholder="Bot, Task, atau pengaturan"
          className="min-w-0 grow bg-transparent text-[17px] text-primary placeholder:text-tertiary"
        />
      </label>
      {found.length > 0 && <Heading>Bot</Heading>}
      {found.map((bot) => (
        <Row
          key={bot.id}
          lead={<Face id={bot.id} />}
          title={bot.name}
          note={bot.role}
          onClick={() => push('chat', bot.id)}
        />
      ))}
      {tasks.length > 0 && <Heading>Task</Heading>}
      {tasks.map((task) => (
        <Row
          key={task.id}
          title={task.title}
          note={task.project}
          onClick={() => push('review', task.id)}
        />
      ))}
      {pages.length > 0 && <Heading>Pengaturan</Heading>}
      {pages.map(([Icon, name, note, page, id]) => (
        <Row
          key={name}
          lead={<Icon size={22} className="text-secondary" aria-hidden />}
          title={name}
          note={note}
          onClick={() => push(page, id)}
        />
      ))}
      {!found.length && !tasks.length && !pages.length && (
        <p className="px-5 pt-8 text-[17px] text-secondary">
          Tidak ada yang cocok. Coba nama Bot atau judul Task.
        </p>
      )}
    </PageFrame>
  )
}
