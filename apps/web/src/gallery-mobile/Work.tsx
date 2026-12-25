// The day as a tape, the Board one column at a time, and Goals.
import clsx from 'clsx'
import { Pause, Play, Plus } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { botOf } from './data'
import { SwipeRow } from './gestures'
import { BigButton, Face, IconButton, Row, TabHeader } from './kit'
import { Segmented } from './Segmented'
import { useApp } from './store'
import { columns, goals } from './workData'

import type { Routine, Ticket } from './workData'

function Stop({ item }: { item: Routine }) {
  const { paused, toggleRoutine, notify, push, wake, awake } = useApp()
  const off = paused.includes(item.id)
  const done = item.result !== undefined

  return (
    <SwipeRow
      action={off ? 'Lanjutkan' : 'Jeda'}
      icon={off ? Play : Pause}
      onAction={() => {
        toggleRoutine(item.id)
        notify(off ? `${item.title} lanjut lagi` : `${item.title} dijeda`, () =>
          toggleRoutine(item.id),
        )
      }}
    >
      <button
        type="button"
        onClick={() => push('chat', item.bot)}
        className={clsx(
          'm-stop flex w-full items-center gap-3 px-5 py-3 text-left',
          off && 'opacity-50',
        )}
      >
        <span className="w-[50px] shrink-0 text-[15px] tabular-nums text-secondary">{item.at}</span>
        <Face id={item.bot} size={44} />
        <span className="min-w-0 grow">
          <span className="block text-[17px] leading-snug text-primary">{item.title}</span>
          <span className={clsx('block text-[15px]', item.failed ? 'text-error' : 'text-tertiary')}>
            {off
              ? 'Dijeda'
              : done
                ? item.failed
                  ? `Gagal, ${item.result?.toLowerCase() ?? ''}`
                  : item.result
                : botOf(item.bot).name}
          </span>
        </span>
      </button>
      {item.failed && !awake.includes('box') && (
        <button
          type="button"
          onClick={() => wake('box')}
          className="m-press mb-2 ml-[138px] min-h-11 rounded-full bg-surface-sunken px-4 text-[15px] font-medium text-primary"
        >
          Bangunkan Studio Box
        </button>
      )}
    </SwipeRow>
  )
}

function Today() {
  const { routines } = useApp()

  return (
    <div className="m-scroll grow overflow-y-auto pb-[var(--m-clear)] pt-4">
      {routines
        .filter((item) => item.result)
        .map((item) => (
          <Stop key={item.id} item={item} />
        ))}
      <div
        className="flex items-center gap-3 px-5 py-2"
        role="separator"
        aria-label="Sekarang 14.05"
      >
        <span className="w-[50px] text-[15px] font-semibold tabular-nums text-status-attention">
          14.05
        </span>
        <span className="h-[3px] grow rounded-full bg-accent-primary" />
      </div>
      {routines
        .filter((item) => !item.result)
        .map((item) => (
          <Stop key={item.id} item={item} />
        ))}
    </div>
  )
}

function TicketCard({ ticket, carry }: { ticket: Ticket; carry: () => void }) {
  const { setSheet } = useApp()
  const timer = useRef(0)
  const long = useRef(false)
  const stop = () => window.clearTimeout(timer.current)

  return (
    <button
      type="button"
      onPointerDown={() => {
        long.current = false
        timer.current = window.setTimeout(() => {
          long.current = true
          carry()
        }, 380)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        if (!long.current) setSheet({ name: 'ticket', id: ticket.id })
      }}
      className="m-press w-full rounded-[20px] bg-surface-raised p-4 text-left shadow-[0_1px_3px_rgba(0,0,0,0.09)]"
    >
      <span className="block font-mono text-[13px] text-tertiary">{ticket.id}</span>
      <span className="mt-1 block text-[19px] font-medium leading-snug text-primary">
        {ticket.title}
      </span>
      <span className="mt-4 flex items-center gap-2.5 text-[15px] text-secondary">
        <Face id={ticket.bot} size={34} />
        {botOf(ticket.bot).name}
        <span
          className={clsx(
            'ml-auto',
            ticket.state === 'Perlu kamu' && 'font-medium text-status-attention',
          )}
        >
          {ticket.state}
        </span>
      </span>
    </button>
  )
}

function Board() {
  const { board, moveTicket, notify } = useApp()
  const [column, setColumn] = useState(1)
  const [carried, setCarried] = useState<Ticket | null>(null)
  const strip = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (strip.current) strip.current.scrollLeft = strip.current.clientWidth
  }, [])
  const show = (index: number) =>
    strip.current?.scrollTo({ left: index * strip.current.clientWidth, behavior: 'smooth' })

  return (
    <div className="relative flex min-h-0 grow flex-col">
      <div className="m-scroll flex shrink-0 gap-6 overflow-x-auto px-5 pt-4" role="tablist">
        {columns.map((name, i) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={column === i}
            onClick={() => show(i)}
            className={clsx(
              'min-h-11 whitespace-nowrap border-b-[3px] text-[17px]',
              column === i
                ? 'border-accent-primary font-semibold text-primary'
                : 'border-transparent text-tertiary',
            )}
          >
            {name} {board.filter((item) => item.column === i).length}
          </button>
        ))}
      </div>
      <div
        ref={strip}
        onScroll={({ currentTarget: el }) => setColumn(Math.round(el.scrollLeft / el.clientWidth))}
        className="m-scroll flex min-h-0 grow snap-x snap-mandatory overflow-x-auto"
      >
        {columns.map((name, i) => (
          <div
            key={name}
            className="m-scroll h-full w-full shrink-0 snap-center space-y-3 overflow-y-auto px-5 pb-[calc(var(--m-tabs)+80px)] pt-4"
          >
            {board
              .filter((item) => item.column === i && item.id !== carried?.id)
              .map((item) => (
                <TicketCard key={item.id} ticket={item} carry={() => setCarried(item)} />
              ))}
          </div>
        ))}
      </div>
      {carried && (
        <div className="absolute inset-x-3 bottom-[calc(var(--m-tabs)+6px)] rounded-[24px] bg-action-primary p-4 text-inverse">
          <p className="text-[17px] font-semibold">{carried.title}</p>
          <p className="mb-3 mt-0.5 text-[15px] opacity-75">Geser ke kolom tujuan, lalu taruh.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setCarried(null)}
              className="m-press min-h-12 rounded-[14px] px-4 text-[17px] font-medium"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                const from = carried.column

                moveTicket(carried.id, column)
                setCarried(null)
                notify(
                  column === 1 && from !== 1
                    ? `${botOf(carried.bot).name} mulai mengerjakan`
                    : `Dipindah ke ${columns[column]}`,
                  () => moveTicket(carried.id, from),
                )
              }}
              className="m-press min-h-12 grow rounded-[14px] bg-accent-primary text-[17px] font-semibold text-onattention"
            >
              Taruh di {columns[column]}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Goals() {
  const { notify, push, setCover } = useApp()
  const [stopped, setStopped] = useState<string[]>([])

  return (
    <div className="m-scroll grow overflow-y-auto pb-[var(--m-clear)] pt-4">
      {goals.map((goal) => {
        const off = stopped.includes(goal.id)
        const toggle = () =>
          setStopped((now) => (off ? now.filter((id) => id !== goal.id) : [...now, goal.id]))

        return (
          <SwipeRow
            key={goal.id}
            action={off ? 'Lanjutkan' : 'Jeda'}
            icon={off ? Play : Pause}
            onAction={() => {
              toggle()
              notify(off ? 'Goal lanjut lagi' : 'Goal dijeda. Tidak ada Bot yang mengerjakannya.')
            }}
          >
            <Row
              lead={<Face id={goal.bot} size={56} />}
              title={<span className="font-semibold">{goal.title}</span>}
              note={off ? 'Dijeda' : `${goal.state}. ${goal.next}`}
              noteClass={!off && goal.state === 'Terhambat' ? 'text-status-attention' : undefined}
              onClick={() =>
                goal.state === 'Terhambat' ? setCover('deck') : push('chat', goal.bot)
              }
            />
          </SwipeRow>
        )
      })}
      <div className="px-5 pt-5">
        <BigButton tone="quiet" className="w-full" onClick={() => push('chat', 'mochi')}>
          Titipkan tanggung jawab baru
        </BigButton>
      </div>
    </div>
  )
}

const views = [
  ['today', 'Hari ini'],
  ['board', 'Board'],
  ['goals', 'Goals'],
] as const

export function Work() {
  const { work, setWork, setSheet } = useApp()

  return (
    <div className="flex h-full flex-col">
      <TabHeader title="Kerja">
        <IconButton
          icon={Plus}
          label="Tambah pekerjaan"
          onClick={() => setSheet({ name: 'compose', id: 'mochi' })}
        />
      </TabHeader>
      <Segmented label="Tampilan kerja" options={views} value={work} onChange={setWork} />
      {work === 'today' ? <Today /> : work === 'board' ? <Board /> : <Goals />}
    </div>
  )
}
