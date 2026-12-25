// One phone's state: where it is, what was decided, what was said. No API behind it.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { botOf, computers, decisions, messages, threads } from './data'
import { codeTasks, routines, tickets } from './workData'

import type { Message } from './data'

export type Os = 'ios' | 'android'
export type Tab = 'office' | 'chats' | 'code' | 'work'
export type Page =
  | 'chat'
  | 'bot'
  | 'new-bot'
  | 'review'
  | 'terminal'
  | 'remote'
  | 'account'
  | 'computers'
  | 'market'
  | 'usage'
  | 'search'
  | 'list'
export type Route = { page: Page; id: string; key: number }
export type Cover = 'connect' | 'lock' | 'widgets' | 'deck' | null
export type Sheet = {
  name: 'servers' | 'attach' | 'run' | 'ship' | 'compose' | 'ticket'
  id: string
} | null
export type WorkView = 'today' | 'board' | 'goals'
export type Start = {
  tab?: Tab
  work?: WorkView
  stack?: { page: Page; id?: string }[]
  cover?: Cover
  sheet?: Sheet
  room?: number
  talking?: boolean
}
type Toast = { text: string; undo?: () => void; key: number } | null

let serial = 0
const uid = () => ++serial
// Matches the time drawn in the status bar.
const NOW = '14.05'

/** What the Bot answers after a message, so a sent message always leads somewhere. */
const answers: Record<string, string> = {
  mochi: 'Siap. Aku bagi ke Bot yang tepat dan kabari kalau ada yang perlu kamu putuskan.',
  aria: 'Oke, kukerjakan di cabang terpisah. Perubahannya nanti muncul di tab Code.',
  luna: 'Baik, aku cari dulu sumbernya lalu kirim ringkasan.',
  maya: 'Kucek sekarang. Tidak ada yang kuubah sebelum kamu setuju.',
  pico: 'Siap. Kuuji begitu Studio Box menyala.',
}

function useTimers() {
  const timers = useRef(new Set<number>())

  useEffect(() => {
    const running = timers.current

    return () => running.forEach((id) => window.clearTimeout(id))
  }, [])

  return (run: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id)
      run()
    }, ms)

    timers.current.add(id)

    return () => window.clearTimeout(id)
  }
}

export function usePhone(start: Start, os: Os, online: boolean) {
  const later = useTimers()
  const [tab, setTab] = useState<Tab>(start.tab ?? 'office')
  const [work, setWork] = useState<WorkView>(start.work ?? 'today')
  const [stack, setStack] = useState<Route[]>(() =>
    (start.stack ?? []).map(({ page, id = '' }) => ({ page, id, key: uid() })),
  )
  const [cover, setCover] = useState<Cover>(start.cover ?? null)
  const [sheet, setSheet] = useState<Sheet>(start.sheet ?? null)
  const [talking, setTalking] = useState(start.talking ?? false)
  const [toast, setToast] = useState<Toast>(null)
  const [pending, setPending] = useState(decisions)
  const [chats, setChats] = useState(messages)
  const [typing, setTyping] = useState<string | null>(null)
  const [running, setRunning] = useState(true)
  const [awake, setAwake] = useState(() => computers.filter((c) => c.awake).map((c) => c.id))
  const [waking, setWaking] = useState<string | null>(null)
  const [board, setBoard] = useState(tickets)
  const [code, setCode] = useState(codeTasks)
  const [paused, setPaused] = useState<string[]>([])

  const notify = (text: string, undo?: () => void) => {
    const key = uid()

    setToast({ text, undo, key })
    later(() => setToast((now) => (now?.key === key ? null : now)), 3600)
  }
  const append = (thread: string, message: Omit<Message, 'id' | 'time'>) =>
    setChats((all) => ({
      ...all,
      [thread]: [...(all[thread] ?? []), { ...message, id: `n${String(uid())}`, time: NOW }],
    }))

  return {
    os,
    online,
    tab,
    work,
    stack,
    cover,
    sheet,
    talking,
    toast,
    pending,
    chats,
    typing,
    running,
    awake,
    waking,
    board,
    code,
    paused,
    routines,
    firstRoom: start.room ?? 0,
    notify,
    setWork,
    setTalking,
    setSheet,
    setCover,
    setRunning,
    go: (next: Tab) => {
      setTab(next)
      setStack([])
    },
    push: (page: Page, id = '') => {
      setSheet(null)
      setStack((now) => [...now, { page, id, key: uid() }])
    },
    pop: () => setStack((now) => now.slice(0, -1)),
    say: (thread: string, text: string, reply?: string) => {
      append(thread, { from: 'me', text, reply, queued: !online })
      if (!online) return
      const members = threads.find((item) => item.id === thread)?.members ?? [thread]
      const named = members.find((id) => text.toLowerCase().includes(`@${id}`))
      const bot = named ?? members[0]

      later(() => setTyping(thread), 500)
      later(() => {
        setTyping(null)
        append(thread, { from: bot, text: answers[bot] ?? answers.mochi })
      }, 2100)
    },
    decide: (id: string, verdict: string) => {
      const index = pending.findIndex((item) => item.id === id)

      if (index < 0) return
      const item = pending[index]

      setPending((now) => now.filter((other) => other.id !== id))
      notify(`${verdict} · ${botOf(item.bot).name}`, () => {
        setToast(null)
        setPending((now) => [...now.slice(0, index), item, ...now.slice(index)])
      })
    },
    wake: (id: string) => {
      setWaking(id)
      later(() => {
        setWaking(null)
        setAwake((now) => [...now, id])
        notify('Studio Box menyala. Pico siap bekerja.')
      }, 2200)
    },
    moveTicket: (id: string, column: number) =>
      setBoard((now) => now.map((item) => (item.id === id ? { ...item, column } : item))),
    setCodeStatus: (id: string, status: (typeof codeTasks)[number]['status'], note: string) =>
      setCode((now) => now.map((item) => (item.id === id ? { ...item, status, note } : item))),
    toggleRoutine: (id: string) =>
      setPaused((now) => (now.includes(id) ? now.filter((item) => item !== id) : [...now, id])),
  }
}

export type Phone = ReturnType<typeof usePhone>
export const PhoneContext = createContext<Phone | null>(null)

export function useApp(): Phone {
  const phone = useContext(PhoneContext)

  if (!phone) throw new Error('A mobile screen needs a phone around it')

  return phone
}

/** Counts up while mounted, for a run's elapsed time. */
export function useSeconds(from: number, active = true) {
  const [seconds, setSeconds] = useState(from)

  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setSeconds((now) => now + 1), 1000)

    return () => window.clearInterval(timer)
  }, [active])

  return useMemo(
    () => `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`,
    [seconds],
  )
}
