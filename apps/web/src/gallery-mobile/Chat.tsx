// A conversation. Pull a message right to answer it; the run stays pinned above the composer.
import clsx from 'clsx'
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion'
import { ArrowUp, CornerUpLeft, FileText, Info, Plus, Square, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { botOf, decisions, runSteps, threads } from './data'
import { Face, IconButton, NavBar } from './kit'
import { spring } from './motion'
import { useApp, useSeconds } from './store'

import type { Message } from './data'

function Bubble({
  message,
  group,
  onReply,
}: {
  message: Message
  group: boolean
  onReply: () => void
}) {
  const { push, setCover, pending } = useApp()
  const mine = message.from === 'me'
  const x = useMotionValue(0)
  const hint = useTransform(x, [12, 60], [0, 1])
  const decision = decisions.find((item) => item.id === message.decision)
  const open = pending.some((item) => item.id === message.decision)

  return (
    <div className={clsx('relative flex items-end gap-2 px-4', mine && 'justify-end')}>
      <motion.span
        style={{ opacity: hint, scale: hint }}
        className="absolute left-3 top-1/2 -mt-4 grid size-8 place-items-center rounded-full bg-surface-sunken text-primary"
      >
        <CornerUpLeft size={17} aria-hidden />
      </motion.span>
      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0, right: 0.55 }}
        style={{ x }}
        onDragEnd={(_, { offset }) => {
          if (offset.x > 90) onReply()
          void animate(x, 0, spring)
        }}
        className={clsx('flex max-w-[86%] items-end gap-2', !mine && !group && 'max-w-[90%]')}
      >
        {group && !mine && <Face id={message.from} size={32} />}
        <div
          className={clsx(
            'min-w-0 rounded-[22px] px-4 py-2.5 text-[17px] leading-[1.42] text-primary',
            mine
              ? 'rounded-br-[6px] bg-[rgb(var(--color-bubble-user))]'
              : 'rounded-bl-[6px] bg-[rgb(var(--color-bubble-assistant))]',
          )}
        >
          {group && !mine && (
            <span className="block text-[15px] font-semibold">{botOf(message.from).name}</span>
          )}
          {message.reply && (
            <span className="mb-1.5 block truncate rounded-lg bg-state-selected px-2.5 py-1 text-[15px] text-secondary">
              {message.reply}
            </span>
          )}
          {message.text}
          {decision && (
            <span className="block w-[250px]">
              <span className="block font-semibold">{decision.title}</span>
              <code className="my-2 block break-words rounded-xl bg-[#16151d] px-3 py-2 font-mono text-[13px] text-[#f3f1ff]">
                {decision.command}
              </code>
              <button
                type="button"
                disabled={!open}
                onClick={() => setCover('deck')}
                className="m-press mb-1 min-h-11 w-full rounded-xl bg-action-primary text-[15px] font-semibold text-inverse disabled:bg-state-selected disabled:text-secondary"
              >
                {open ? 'Putuskan' : 'Sudah diputuskan'}
              </button>
            </span>
          )}
          {message.file && (
            <button
              type="button"
              onClick={() => push('list', 'files')}
              className="mb-1 mt-2.5 flex min-h-11 w-full items-center gap-3 rounded-xl bg-surface-sheet p-3 text-left"
            >
              <FileText size={24} className="shrink-0 text-link" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-medium">{message.file.name}</span>
                <span className="block text-[13px] text-tertiary">{message.file.size}</span>
              </span>
            </button>
          )}
          <span className="mt-0.5 block text-right text-[12px] tabular-nums text-tertiary">
            {message.queued ? 'Menunggu koneksi' : message.time}
          </span>
        </div>
      </motion.div>
    </div>
  )
}

function RunBar() {
  const { running, setSheet, setRunning, notify } = useApp()
  const time = useSeconds(134, running)
  const [step, setStep] = useState(2)

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setStep((now) => (now + 1) % runSteps.length), 4200)

    return () => window.clearInterval(timer)
  }, [running])

  if (!running) return null

  return (
    <div className="mx-3 mb-2 flex items-center rounded-[20px] bg-surface-raised pl-1.5 shadow-[0_2px_14px_rgba(0,0,0,0.1)]">
      <button
        type="button"
        onClick={() => setSheet({ name: 'run', id: 'mochi' })}
        className="flex min-h-[52px] min-w-0 grow items-center gap-2.5 text-left"
      >
        <Face id="mochi" size={38} live />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium text-primary">
            {runSteps[step]}
          </span>
          <span className="block text-[13px] tabular-nums text-tertiary">
            Langkah {step + 1} dari {runSteps.length}, {time}
          </span>
        </span>
      </button>
      <IconButton
        icon={Square}
        label="Hentikan balasan"
        onClick={() => {
          setRunning(false)
          notify('Balasan dihentikan. Goal tetap berjalan.', () => setRunning(true))
        }}
      />
    </div>
  )
}

function Composer({ id, reply, clear }: { id: string; reply: string; clear: () => void }) {
  const { say, setSheet, os } = useApp()
  const [draft, setDraft] = useState('')
  const thread = threads.find((item) => item.id === id) ?? threads[0]
  const last = draft.split(/\s/).at(-1) ?? ''
  const mention = thread.kind === 'group' && last.startsWith('@')
  const send = () => {
    if (!draft.trim()) return
    say(id, draft.trim(), reply || undefined)
    setDraft('')
    clear()
  }

  return (
    <div className="shrink-0 px-3 pb-[calc(var(--m-bottom)+4px)]">
      {mention && (
        <div className="m-scroll mb-2 flex gap-2 overflow-x-auto">
          {thread.members
            .filter((member) => member.startsWith(last.slice(1).toLowerCase()))
            .map((member) => (
              <button
                key={member}
                type="button"
                onClick={() =>
                  setDraft(`${draft.slice(0, draft.length - last.length)}@${botOf(member).name} `)
                }
                className="m-press flex min-h-11 items-center gap-2 rounded-full bg-surface-sunken pl-1.5 pr-4 text-[15px] font-medium text-primary"
              >
                <Face id={member} size={34} />
                {botOf(member).name}
              </button>
            ))}
        </div>
      )}
      {reply && (
        <div className="mb-2 flex items-center rounded-[14px] bg-surface-sunken pl-4 text-[15px] text-secondary">
          <span className="grow truncate">{reply}</span>
          <IconButton icon={X} label="Batal membalas" onClick={clear} />
        </div>
      )}
      <form
        className="flex items-end gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <IconButton
          icon={Plus}
          label="Tambahkan"
          onClick={() => setSheet({ name: 'attach', id })}
        />
        <textarea
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              send()
            }
          }}
          aria-label={`Pesan ke ${thread.title}`}
          placeholder={
            thread.kind === 'group' ? 'Pesan, atau @ satu Bot' : `Pesan ke ${thread.title}`
          }
          className={clsx(
            'field-sizing-content max-h-32 min-h-11 min-w-0 grow resize-none bg-surface-sunken px-4 py-[9px] text-[17px] leading-[26px] text-primary placeholder:text-tertiary',
            os === 'ios' ? 'rounded-[22px]' : 'rounded-[26px]',
          )}
        />
        <button
          type="submit"
          aria-label="Kirim"
          disabled={!draft.trim()}
          className="m-press grid size-11 shrink-0 place-items-center rounded-full bg-action-primary text-inverse disabled:bg-surface-sunken disabled:text-tertiary"
        >
          <ArrowUp size={22} aria-hidden />
        </button>
      </form>
    </div>
  )
}

export function Chat({ id }: { id: string }) {
  const { chats, typing, push, online } = useApp()
  const [reply, setReply] = useState('')
  const thread = threads.find((item) => item.id === id) ?? threads[0]
  const group = thread.kind === 'group'
  const end = useRef<HTMLDivElement>(null)
  const list = chats[thread.id]
  const note = group
    ? `${thread.members.map((m) => botOf(m).name).join(', ')}, dan kamu`
    : botOf(id).role

  // Scrolling the list itself, since scrollIntoView would also move the gallery around the phone.
  useEffect(() => {
    const box = end.current?.parentElement

    box?.scrollTo({ top: box.scrollHeight })
  }, [list.length, typing])

  return (
    <div className="flex h-full flex-col bg-surface-canvas">
      <NavBar
        title={thread.title}
        note={online ? note : 'Offline, pesan dikirim nanti'}
        onTitle={() => push('bot', group ? thread.members[0] : id)}
        right={
          <IconButton
            icon={Info}
            label="Rincian"
            onClick={() => push('bot', group ? thread.members[0] : id)}
          />
        }
      />
      <div className="m-scroll flex grow flex-col gap-2.5 overflow-y-auto overflow-x-hidden pb-4 pt-3">
        <span className="grow" />
        {list.map((message) => (
          <Bubble
            key={message.id}
            message={message}
            group={group}
            onReply={() => setReply(message.text || 'Permintaan izin')}
          />
        ))}
        <AnimatePresence>
          {typing === thread.id && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-2.5 px-4 text-[15px] text-tertiary"
              role="status"
            >
              <Face id={thread.members[0]} size={36} live /> sedang menulis…
            </motion.div>
          )}
        </AnimatePresence>
        <div ref={end} />
      </div>
      {id === 'mochi' && <RunBar />}
      <Composer id={thread.id} reply={reply} clear={() => setReply('')} />
    </div>
  )
}
