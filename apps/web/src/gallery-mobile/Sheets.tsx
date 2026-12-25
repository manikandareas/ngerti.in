// Short choices that rise from the bottom and never leave the page beneath.
import clsx from 'clsx'
import {
  AtSign,
  Camera,
  Check,
  CornerDownRight,
  FileUp,
  Image,
  ListPlus,
  Loader,
  Plus,
  Shield,
  Sparkles,
} from 'lucide-react'
import { useState } from 'react'

import { botOf, bots, runSteps } from './data'
import { BottomSheet } from './gestures'
import { BigButton, Face, Row, Toggle } from './kit'
import { useApp } from './store'
import { columns } from './workData'

const servers = [
  ['Studio Pagi', 'ngertiin.contoh.id', '24 md'],
  ['Pribadi', 'demo.ngerti.in', '61 md'],
]

function Servers() {
  const { online, setCover, setSheet } = useApp()

  return (
    <>
      {servers.map(([name, host, delay], i) => (
        <Row
          key={host}
          title={<span className="font-semibold">{name}</span>}
          note={online ? `${host}, ${delay}` : `${host}, terakhir tersambung 14.02`}
          end={
            i === 0 ? <Check size={22} className="text-primary" aria-label="Dipakai" /> : <span />
          }
          onClick={() => setSheet(null)}
        />
      ))}
      <Row
        lead={<Plus size={22} aria-hidden />}
        title="Sambungkan server"
        onClick={() => {
          setSheet(null)
          setCover('connect')
        }}
      />
    </>
  )
}

const things = [
  [Camera, 'Foto', 'Papan tulis, error, struk'],
  [Image, 'Galeri', 'Sampai 20 file'],
  [FileUp, 'File', 'Sampai 100 MB per file'],
  [Sparkles, 'Skill', 'Pakai cara kerja tim'],
  [AtSign, 'Sebut', 'Orang, Bot, atau Task'],
] as const

function Attach() {
  const { setSheet, notify } = useApp()
  const [full, setFull] = useState(false)

  return (
    <>
      {things.map(([Icon, name, note]) => (
        <Row
          key={name}
          lead={<Icon size={23} className="text-secondary" aria-hidden />}
          title={name}
          note={note}
          onClick={() => {
            setSheet(null)
            notify(`${name} dibuka di aplikasi sungguhan`)
          }}
        />
      ))}
      <Row
        lead={<Shield size={23} className="text-secondary" aria-hidden />}
        title="Full Access"
        note={full ? 'Semua perintah jalan tanpa bertanya' : 'Perintah berisiko bertanya dulu'}
        end={<Toggle label="Full Access" on={full} onChange={() => setFull(!full)} />}
      />
    </>
  )
}

function Run() {
  const { running, say, setSheet, setRunning } = useApp()
  const [text, setText] = useState('')
  const send = () => {
    say('mochi', text.trim())
    setSheet(null)
  }

  return (
    <div className="px-6">
      <ol className="space-y-4 pb-6">
        {runSteps.map((step, i) => (
          <li
            key={step}
            className={clsx('flex gap-3 text-[17px]', i > 2 ? 'text-tertiary' : 'text-primary')}
          >
            {i < 2 ? (
              <Check size={21} className="mt-0.5 text-success" aria-hidden />
            ) : (
              <Loader
                size={21}
                className={clsx('mt-0.5', i === 2 && running && 'animate-spin')}
                aria-hidden
              />
            )}
            {step}
          </li>
        ))}
      </ol>
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label="Arahkan Mochi"
        placeholder="Tambahkan arahan"
        className="mb-3 min-h-[52px] w-full rounded-[16px] bg-surface-sunken px-4 text-[17px] text-primary placeholder:text-tertiary"
      />
      <div className="flex gap-2.5">
        <BigButton tone="quiet" className="flex-1 !px-2" disabled={!text.trim()} onClick={send}>
          <ListPlus size={20} aria-hidden /> Antrekan
        </BigButton>
        <BigButton className="flex-1 !px-2" disabled={!text.trim()} onClick={send}>
          <CornerDownRight size={20} aria-hidden /> Belokkan
        </BigButton>
      </div>
      <button
        type="button"
        onClick={() => {
          setRunning(false)
          setSheet(null)
        }}
        className="mt-2 min-h-[52px] w-full text-[17px] font-medium text-error"
      >
        Hentikan balasan ini
      </button>
    </div>
  )
}

function Ship({ id }: { id: string }) {
  const { setSheet, setCodeStatus, notify, pop } = useApp()
  const fixing = id.startsWith('fix:')
  const [draft, setDraft] = useState(false)
  const task = id.replace('fix:', '')

  function done() {
    setCodeStatus(
      task,
      fixing ? 'working' : 'settled',
      fixing ? 'Memperbaiki komentarmu' : 'PR #219 menunggu cek',
    )
    setSheet(null)
    pop()
    notify(fixing ? 'Komentar terkirim. Bot mulai memperbaiki.' : 'PR #219 dibuka')
  }

  return (
    <div className="px-6">
      <p className="text-[17px] leading-relaxed text-secondary">
        {fixing
          ? 'Bot akan mengubah kode di cabang yang sama, lalu meminta kamu membacanya lagi.'
          : 'fix: minta izin mikrofon saat onboarding. 3 file, dari fix/mic-permission ke main.'}
      </p>
      {!fixing && (
        <div className="-mx-5 my-2">
          <Row
            title="Buka sebagai draf"
            end={<Toggle label="Buka sebagai draf" on={draft} onChange={() => setDraft(!draft)} />}
          />
        </div>
      )}
      <BigButton className="mt-4 w-full" onClick={done}>
        {fixing ? 'Kirim ke Bot' : draft ? 'Push dan buka draf PR' : 'Push dan buka PR'}
      </BigButton>
    </div>
  )
}

function Compose({ id }: { id: string }) {
  const { say, push } = useApp()
  const [to, setTo] = useState(id)
  const [text, setText] = useState('')

  return (
    <div className="px-6">
      <div
        className="m-scroll -mx-6 flex gap-4 overflow-x-auto px-6 py-1.5"
        role="radiogroup"
        aria-label="Untuk siapa"
      >
        {bots.map((bot) => (
          <button
            key={bot.id}
            type="button"
            role="radio"
            aria-checked={to === bot.id}
            onClick={() => setTo(bot.id)}
            className="m-who grid shrink-0 justify-items-center gap-1 text-[13px] text-secondary"
          >
            <Face id={bot.id} size={58} />
            {bot.name}
          </button>
        ))}
      </div>
      <textarea
        rows={4}
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label={`Tugas untuk ${botOf(to).name}`}
        placeholder={`Apa yang harus ${botOf(to).name} selesaikan?`}
        className="mt-4 w-full resize-none bg-transparent text-[21px] leading-snug text-primary placeholder:text-tertiary"
      />
      <BigButton
        className="w-full"
        disabled={!text.trim()}
        onClick={() => {
          say(to, text.trim())
          push('chat', to)
        }}
      >
        Kirim ke {botOf(to).name}
      </BigButton>
    </div>
  )
}

function TicketSheet({ id }: { id: string }) {
  const { board, moveTicket, push } = useApp()
  const ticket = board.find((item) => item.id === id)

  if (!ticket) return null

  return (
    <div className="px-6">
      <p className="mb-4 flex items-center gap-2.5 text-[17px] text-secondary">
        <Face id={ticket.bot} size={36} /> {botOf(ticket.bot).name}, {ticket.state.toLowerCase()}
      </p>
      <div className="mb-5 grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Kolom">
        {columns.map((name, i) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={ticket.column === i}
            onClick={() => moveTicket(id, i)}
            className="m-choice text-[17px] font-medium text-primary"
          >
            {name}
          </button>
        ))}
      </div>
      <BigButton className="w-full" onClick={() => push('chat', ticket.bot)}>
        Buka percakapan
      </BigButton>
    </div>
  )
}

const titles = {
  servers: 'Server',
  attach: 'Tambahkan',
  run: 'Briefing sore',
  ship: 'Kirim perubahan',
  compose: 'Tugas baru',
  ticket: 'Ticket',
}

export function Sheets() {
  const { sheet, setSheet, board } = useApp()
  const name = sheet?.name ?? 'servers'
  const title =
    name === 'ticket' ? (board.find((item) => item.id === sheet?.id)?.title ?? '') : titles[name]

  return (
    <BottomSheet open={sheet !== null} title={title} onClose={() => setSheet(null)}>
      {sheet?.name === 'servers' && <Servers />}
      {sheet?.name === 'attach' && <Attach />}
      {sheet?.name === 'run' && <Run />}
      {sheet?.name === 'ship' && <Ship id={sheet.id} />}
      {sheet?.name === 'compose' && <Compose id={sheet.id} />}
      {sheet?.name === 'ticket' && <TicketSheet id={sheet.id} />}
    </BottomSheet>
  )
}
