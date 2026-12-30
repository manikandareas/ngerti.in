import { ChevronRight, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { Composer } from './redesign/Composer'
import { Face, secondary, subtle } from './redesign/shared'
import { bots, decision, group, tasks, goal, routine, ticket, user, studio } from './sample'

import type { Actions } from './redesign/shared'
import type { ReactNode } from 'react'

const links = [
  ...bots.map((bot) => ({ id: bot.id, name: bot.name })),
  group,
  ...tasks.map((task) => ({ id: task.id, name: task.title })),
  { id: 'goal', name: goal.title },
  { id: 'routine', name: routine.name },
  { id: 'board', name: ticket.title },
]
const screens: Partial<Record<string, string>> = {
  search: 'Cari di ruang kerja',
  tasks: 'Tugas terbaru',
  account: studio,
  profile: user.name,
  settings: 'Pengaturan',
  new: 'Tugas baru',
  agent: 'Tugas baru',
  inbox: 'Kotak masuk',
  reply: 'Jawab Mochi',
  boards: 'Papan',
  create: 'Obrolan baru',
  group: 'Grup baru',
  bot: 'Bot baru',
  code: 'Kode',
  integrations: 'Marketplace',
}

const notes: Partial<Record<string, string>> = {
  goal: goal.progress,
  routine: 'Jadwal berikutnya dalam 45 menit.',
  account: user.name,
  code: 'Belum ada proyek kode di Studio Sore.',
  integrations: 'Temukan aplikasi dan keterampilan untuk Bot kamu.',
  board: `${ticket.key} · Berjalan`,
  [group.id]: group.message,
}

// Show only the first step beyond Home. All edits disappear when the frame reloads.
export function Destination({
  id,
  title: customTitle,
  open,
  close,
  answer,
  respond,
}: Actions & { id: string; title?: string; close: () => void }) {
  const [search, filter] = useState('')

  const title =
    customTitle ?? links.find((item) => item.id === id)?.name ?? screens[id] ?? 'Ruang kerja'

  function finish(value: string) {
    respond(value)
    close()
  }
  function list(items: { id: string; name: string }[]) {
    return items.length ? (
      <div>
        {items.map((item) => (
          <button
            key={item.id}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-3 text-left hover:bg-state-hover"
            onClick={() => open(item.id)}
          >
            {item.name}
            <ChevronRight size={14} />
          </button>
        ))}
      </div>
    ) : (
      <p className="py-3 text-secondary">Tidak ada hasil.</p>
    )
  }
  function content() {
    switch (id) {
      case 'profile':
        return (
          <>
            <p className="mb-2 text-secondary">{user.email}</p>
            {list([{ id: 'settings', name: 'Pengaturan' }])}
          </>
        )
      case 'settings':
        return list([
          { id: 'profile', name: 'Profil saya' },
          { id: 'account', name: 'Ruang kerja' },
        ])
      case 'search':
        return (
          <>
            <input
              className="mb-2 w-full rounded-lg border border-line-control bg-transparent px-3 py-2"
              type="search"
              aria-label="Cari"
              placeholder="Cari Bot, grup, atau tugas"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
            {list(links.filter((item) => item.name.toLowerCase().includes(search.toLowerCase())))}
          </>
        )
      case 'boards':
        return list([{ id: 'board', name: ticket.title }])
      case 'create':
        return list([
          { id: 'bot', name: 'Bot baru' },
          { id: 'group', name: 'Grup baru' },
        ])
      case 'tasks':
        return list(tasks.map((task) => ({ id: task.id, name: task.title })))
      case 'agent':
      case 'new':
        return <Composer />
      case 'inbox':
      case 'reply':
        return answer ? (
          <p>Semua pertanyaan sudah terjawab.</p>
        ) : (
          <div className="space-y-4">
            <p>{decision.question}</p>
            {id === 'inbox' && (
              <div className="flex flex-wrap gap-2">
                {decision.options.map((option) => (
                  <button key={option} className={secondary} onClick={() => finish(option)}>
                    {option}
                  </button>
                ))}
              </div>
            )}
            <Composer reply onAnswer={finish} />
          </div>
        )
      default:
        return <Detail answer={answer} id={id} />
    }
  }

  return (
    <PreviewDialog title={title} close={close}>
      {content()}
    </PreviewDialog>
  )
}

export function PreviewDialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const element = dialog.current

    if (!element) return

    element.showModal()
    element.querySelector('input')?.focus()

    return () => element.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
      className="m-auto w-[min(440px,96%)] rounded-2xl bg-surface-raised text-sm text-primary shadow-lg backdrop:bg-black/25"
    >
      <div className="p-4">
        <header className="mb-5 flex items-center justify-between gap-1">
          <h2 className="font-semibold">{title}</h2>
          <button className={subtle} onClick={close} aria-label="Tutup">
            <X size={15} />
          </button>
        </header>
        {children}
        <p className="mt-5 text-xs text-tertiary">Pratinjau · Data contoh</p>
      </div>
    </dialog>
  )
}

function Detail({ id, answer }: { id: string; answer: string }) {
  const bot = bots.find((item) => item.id === id)
  const selectedTask = tasks.find((item) => item.id === id)

  if (bot)
    return (
      <div className="flex items-center gap-2">
        <Face bot={bot} size={40} />
        <p>{answer && bot.id === 'mochi' ? 'Sampul buletin sudah dipilih.' : bot.message}</p>
      </div>
    )

  return <p>{selectedTask?.message ?? notes[id] ?? 'Pratinjau ini berakhir di sini.'}</p>
}
