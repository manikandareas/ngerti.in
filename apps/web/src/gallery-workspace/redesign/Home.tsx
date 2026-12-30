import { ArrowUpRight, ChevronRight, CircleCheck, MessageCircle, Plus } from 'lucide-react'
import { useState } from 'react'

import { PixelOffice } from '../../components/secondary-sidebar/PixelOffice'
import { section } from '../options'
import { bots, decision, group, studio } from '../sample'

import { Composer } from './Composer'
import { Face, primary, secondary, subtle, muted, row } from './shared'
import { Plan, Work } from './Work'

import type { Actions, Layout } from './shared'

const today = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full' }).format(new Date())
const heading = 'text-[15px] font-semibold tracking-tight'
const title = 'text-[30px] font-semibold leading-tight tracking-tight'

export function Home(props: Layout) {
  const Page = { a: Focus, b: Compact, c: Studio }[props.design]

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <Page {...props} />
    </div>
  )
}

function Focus(props: Actions) {
  return (
    <div className="mx-auto w-full max-w-[764px] space-y-9 px-7 py-12">
      <header className="space-y-2">
        <p className={muted}>{today}</p>
        <h1 className={title}>Halo, Nara</h1>
      </header>
      <Question {...props} />
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className={heading}>Lanjutkan pekerjaan</h2>
          {section === 'home' && (
            <button className={subtle} onClick={() => props.open('new')}>
              <Plus size={15} />
              Tugas baru
            </button>
          )}
        </div>
        <Work {...props} details />
      </section>
      <details className="border-t border-line-control pt-4">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-[13px] font-medium text-secondary hover:text-primary">
          <ChevronRight size={15} className="[[open]>&]:rotate-90" />
          Tujuan dan rutinitas
          <span className="ml-auto text-xs font-normal">Berikutnya dalam 45 mnt</span>
        </summary>
        <Plan {...props} />
      </details>
    </div>
  )
}

function Question({ answer, respond, open }: Actions) {
  if (answer)
    return (
      <div
        className="flex items-center gap-2 rounded-xl bg-surface-canvas px-4 py-3 text-sm text-secondary"
        role="status"
      >
        <CircleCheck className="shrink-0 text-status-success" size={17} />
        <span className="min-w-0 break-words">
          {answer === 'Selesai'
            ? 'Semua pertanyaan sudah terjawab.'
            : `Pilihanmu tersimpan di simulasi · ${answer}`}
        </span>
        <button className={`${subtle} ml-auto shrink-0`} onClick={() => open('inbox')}>
          Kotak masuk
          <ChevronRight size={14} />
        </button>
      </div>
    )

  return (
    <section className="rounded-2xl border border-line-control bg-surface-sheet p-5 shadow-sm">
      <div className="flex items-center gap-2 text-xs text-secondary">
        <button
          onClick={() => open('mochi')}
          className="flex items-center gap-1.5 font-medium text-primary hover:underline"
        >
          <Face bot={bots[0]} size={30} />
          Mochi
        </button>
        <span>·</span>
        <span className="text-status-attention">Perlu jawaban</span>
        <button
          className={`${subtle} ml-auto`}
          onClick={() => open('inbox')}
          title="Buka kotak masuk"
        >
          <ArrowUpRight size={16} />
        </button>
      </div>
      <h2 className="mb-5 mt-3 text-[17px] font-medium leading-snug tracking-tight">
        {decision.question}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        {decision.options.map((value) => (
          <button key={value} className={secondary} onClick={() => respond(value)}>
            {value}
          </button>
        ))}
        <button className={subtle} onClick={() => open('reply')}>
          <MessageCircle size={14} />
          Jawab sendiri
        </button>
      </div>
    </section>
  )
}

function Compact(props: Actions) {
  const [tab, select] = useState(0)

  return (
    <div className="mx-auto w-full max-w-[804px] space-y-8 px-8 py-12">
      <h1 className={title}>Mulai dari sini, Nara</h1>
      <Composer />
      {!props.answer ? (
        <button
          className="flex w-full items-center gap-3 rounded-2xl bg-surface-sunken px-4 py-3 text-left hover:bg-state-selected"
          onClick={() => props.open('inbox')}
        >
          <Face bot={bots[0]} size={36} />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-xs font-medium text-status-attention">
              Mochi menunggu jawaban
            </span>
            <span className="text-sm">{decision.question}</span>
          </span>
          <ChevronRight size={16} />
        </button>
      ) : (
        <Question {...props} />
      )}
      <section>
        <div className="mb-2 flex items-center gap-5 border-b border-line-control">
          {['Terbaru', 'Berjalan', 'Rencana'].map((item, i) => (
            <button
              key={item}
              aria-pressed={tab === i}
              className="border-b-2 border-transparent py-3 text-sm font-medium text-tertiary hover:text-primary aria-pressed:border-action-primary aria-pressed:text-primary"
              onClick={() => select(i)}
            >
              {item}
            </button>
          ))}
        </div>
        {tab === 2 ? <Plan {...props} /> : <Work {...props} onlyRunning={tab === 1} />}
      </section>
    </div>
  )
}

function Studio(props: Actions) {
  const { open } = props

  return (
    <div className="mx-auto w-full max-w-[1050px] px-7 py-10 @[900px]:px-12">
      <header className="mb-8 flex items-center justify-between gap-3">
        <div>
          <p className={muted}>{today}</p>
          <h1 className={`${title} mt-2`}>{studio}</h1>
        </div>
        <button className={primary} onClick={() => open('new')}>
          <Plus size={16} />
          Tugas baru
        </button>
      </header>
      <div className="grid gap-8 @[710px]:grid-cols-[minmax(0,1fr)_242px] @[900px]:grid-cols-[minmax(0,1fr)_284px] @[900px]:gap-12">
        <div className="min-w-0 space-y-8">
          <Question {...props} />
          <section>
            <h2 className={`${heading} mb-2`}>Pekerjaan terbaru</h2>
            <Work {...props} details />
          </section>
        </div>
        <aside className="min-w-0 space-y-7">
          <section>
            <div className="px-corners mb-3">
              <PixelOffice layout="wide" />
            </div>
            <div className="flex items-center justify-between">
              <h2 className={heading}>Tim kamu</h2>
              <button className={subtle} onClick={() => open(group.id)}>
                Buka grup
                <ArrowUpRight size={14} />
              </button>
            </div>
            <div className="-mx-2">
              {bots.map((bot) => (
                <button className={row} key={bot.id} onClick={() => open(bot.id)}>
                  <Face bot={bot} size={36} />
                  <span className="flex-1 font-medium">
                    {bot.name}
                    <span className={`${muted} block`}>{bot.role}</span>
                  </span>
                  <MessageCircle size={15} className="text-tertiary" />
                </button>
              ))}
            </div>
          </section>
          <section className="border-t border-line-control pt-5">
            <h2 className={heading}>Agenda</h2>
            <div className="-mx-3">
              <Plan {...props} />
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}
