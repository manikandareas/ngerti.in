// The first tab: which computer is awake, who is working, and the one thing that waits on you.
import { CalendarClock, ChevronDown, Search, WifiOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Avatar } from '../components/Avatar'

import { botOf, bots, computers } from './data'
import { Face, Heading, IconButton, Row } from './kit'
import { Room } from './Room'
import { useApp, useSeconds } from './store'

function TopBar() {
  const { online, setSheet, push } = useApp()

  return (
    <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-2 px-4 pt-[var(--m-top)]">
      <button
        type="button"
        onClick={() => setSheet({ name: 'servers', id: '' })}
        className="m-press flex h-11 min-w-0 items-center gap-2 rounded-full bg-surface-sheet pl-3.5 pr-3 text-[15px] font-semibold text-primary"
      >
        {online ? (
          <span className="size-2 rounded-full bg-status-success" />
        ) : (
          <WifiOff size={16} className="text-warning" aria-hidden />
        )}
        <span className="truncate">Studio Pagi</span>
        <ChevronDown size={16} className="text-tertiary" aria-hidden />
      </button>
      <span className="grow" />
      <IconButton
        icon={Search}
        label="Cari"
        onClick={() => push('search')}
        className="bg-surface-sheet"
      />
      <button
        type="button"
        aria-label="Akun dan pengaturan"
        onClick={() => push('account')}
        className="m-press rounded-full ring-2 ring-surface-sheet"
      >
        <Avatar userId="andra" name="Andra" size={42} />
      </button>
    </div>
  )
}

function Rooms() {
  const { firstRoom, awake, online } = useApp()
  const [index, setIndex] = useState(firstRoom)
  const strip = useRef<HTMLDivElement>(null)
  const computer = computers[index]
  const crew = bots.filter((bot) => bot.computer === computer.id)
  const working = crew.filter((bot) => bot.state !== 'idle').length

  useEffect(() => {
    const element = strip.current

    if (element) element.scrollLeft = firstRoom * element.clientWidth
  }, [firstRoom])

  return (
    <div className="relative">
      <div
        ref={strip}
        onScroll={({ currentTarget: el }) =>
          setIndex(Math.min(computers.length - 1, Math.round(el.scrollLeft / el.clientWidth)))
        }
        className="m-scroll flex h-[424px] snap-x snap-mandatory overflow-x-auto"
      >
        {computers.map((item) => (
          <Room key={item.id} computer={item} />
        ))}
      </div>
      <div className="flex items-center gap-3 px-5 pt-3.5">
        <p className="min-w-0 grow truncate text-[15px] text-secondary">
          <strong className="font-semibold text-primary">{computer.name}</strong>
          {' · '}
          {!online
            ? 'terakhir terlihat 14.02'
            : awake.includes(computer.id)
              ? working
                ? `${String(working)} Bot bekerja`
                : 'menyala'
              : 'tidur'}
        </p>
        <span className="flex gap-1.5" aria-hidden>
          {computers.map((item, i) => (
            <span
              key={item.id}
              className={i === index ? 'size-2 bg-action-primary' : 'size-2 bg-line-control'}
            />
          ))}
        </span>
      </div>
    </div>
  )
}

function Waiting() {
  const { pending, setCover } = useApp()

  if (!pending.length)
    return (
      <p className="mx-5 mt-4 rounded-[20px] bg-surface-sunken px-5 py-6 text-[17px] text-secondary">
        Tidak ada yang menunggu kamu. Bot jalan terus.
      </p>
    )
  const [first] = pending

  return (
    <button
      type="button"
      onClick={() => setCover('deck')}
      className="m-press relative mx-4 mt-4 block w-[calc(100%-2rem)] pb-4 text-left"
    >
      {pending.length > 2 && (
        <span className="absolute inset-x-7 bottom-0 h-16 rounded-[20px] bg-accent-primary/35" />
      )}
      {pending.length > 1 && (
        <span className="absolute inset-x-3.5 bottom-2 h-16 rounded-[20px] bg-accent-primary/65" />
      )}
      <span className="relative flex items-center gap-3.5 rounded-[20px] bg-accent-primary p-4 text-onattention">
        <Face id={first.bot} size={52} live />
        <span className="min-w-0 grow">
          <span className="block text-[15px]">
            {botOf(first.bot).name} menunggu
            {pending.length > 1 && `, ${String(pending.length - 1)} lagi di belakangnya`}
          </span>
          <span className="mt-0.5 block text-[19px] font-semibold leading-snug">{first.title}</span>
        </span>
      </span>
    </button>
  )
}

export function Office() {
  const { push, running, paused, routines, setWork, go } = useApp()
  const time = useSeconds(134, running)
  const next = routines.find((item) => !item.result && !paused.includes(item.id))

  return (
    <div className="relative h-full">
      <TopBar />
      <div className="m-scroll h-full overflow-y-auto pb-[var(--m-clear)]">
        <Rooms />
        <Waiting />
        <Heading>Sekarang</Heading>
        <Row
          lead={<Face id="mochi" />}
          title="Briefing sore"
          note={running ? 'Bertanya ke Maya soal biaya' : 'Dihentikan'}
          end={<span className="font-mono text-[15px] tabular-nums text-secondary">{time}</span>}
          onClick={() => push('chat', 'mochi')}
        />
        <Row
          lead={<Face id="aria" />}
          title="Izin mikrofon saat onboarding"
          note="3 perubahan siap kamu baca"
          onClick={() => push('review', 't1')}
        />
        {next && (
          <Row
            lead={
              <span className="grid size-12 place-items-center rounded-full bg-surface-sunken text-secondary">
                <CalendarClock size={22} aria-hidden />
              </span>
            }
            title={next.title}
            note={`Berikutnya jam ${next.at}, oleh ${botOf(next.bot).name}`}
            onClick={() => {
              setWork('today')
              go('work')
            }}
          />
        )}
      </div>
    </div>
  )
}
