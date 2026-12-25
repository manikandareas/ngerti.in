// Reading a change on a phone: one hunk fills the screen, a flick up brings the next.
import clsx from 'clsx'
import { Check, GitPullRequest, MessageSquare, SquareTerminal } from 'lucide-react'
import { useRef, useState } from 'react'

import { BigButton, IconButton, NavBar } from './kit'
import { useApp } from './store'
import { hunks } from './workData'

import type { Hunk } from './workData'

function HunkPage({
  hunk,
  marked,
  onMark,
}: {
  hunk: Hunk
  marked: number | null
  onMark: (line: number | null) => void
}) {
  return (
    <section className="flex h-full shrink-0 snap-start snap-always flex-col justify-center px-1 pb-4">
      <h2 className="px-5 text-[24px] font-semibold leading-[1.22] tracking-[-0.012em] text-white">
        {hunk.about}
      </h2>
      <p className="mt-2 px-5 font-mono text-[13px] text-[#a5a1b8]">{hunk.file}</p>
      <div className="mt-6">
        {hunk.lines.map((line, i) => (
          <button
            key={line.kind + String(line.no)}
            type="button"
            aria-pressed={marked === i}
            onClick={() => onMark(marked === i ? null : i)}
            className={clsx(
              'flex min-h-[34px] w-full items-center gap-3 px-3 text-left font-mono text-[14px] leading-[1.45]',
              line.kind === '+' && 'bg-[#12372a] text-[#b6f5d0]',
              line.kind === '-' && 'bg-[#43202a] text-[#ffc4c8]',
              line.kind === ' ' && 'text-[#cfcbe0]',
              marked === i && 'outline outline-2 -outline-offset-2 outline-accent-primary',
            )}
          >
            <span className="w-6 shrink-0 text-right text-[12px] opacity-60">{line.no}</span>
            <span className="min-w-0 whitespace-pre-wrap break-words">{line.text}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function Done({ seen, notes, id }: { seen: number; notes: string[]; id: string }) {
  const { setSheet, code } = useApp()
  const task = code.find((item) => item.id === id) ?? code[0]

  return (
    <section className="flex h-full shrink-0 snap-start snap-always flex-col justify-center px-6 text-white">
      <h2 className="text-[31px] font-semibold leading-[1.15] tracking-[-0.02em]">
        {notes.length ? `${String(notes.length)} komentar untuk Bot` : 'Semua sudah kamu baca'}
      </h2>
      <p className="mt-3 text-[17px] leading-relaxed text-[#cfcbe0]">
        {notes.length
          ? 'Komentar dikirim sekaligus, jadi Bot memperbaiki semuanya dalam satu putaran.'
          : `${String(seen)} dari ${String(hunks.length)} perubahan kamu tandai oke. 214 uji lolos di ${task.branch}.`}
      </p>
      {notes.map((note, i) => (
        <p
          key={`${String(i)}${note}`}
          className="mt-3 rounded-[14px] bg-white/10 px-4 py-3 text-[17px]"
        >
          {note}
        </p>
      ))}
      <button
        type="button"
        onClick={() => setSheet({ name: 'ship', id: notes.length ? `fix:${id}` : id })}
        className="m-press mt-8 flex min-h-[54px] items-center justify-center gap-2 rounded-[16px] bg-accent-primary text-[17px] font-semibold text-onattention"
      >
        <GitPullRequest size={20} aria-hidden />
        {notes.length ? 'Kirim komentar' : 'Commit dan buka PR'}
      </button>
    </section>
  )
}

export function Review({ id }: { id: string }) {
  const { push, code } = useApp()
  const [page, setPage] = useState(0)
  const [okay, setOkay] = useState<number[]>([])
  const [mark, setMark] = useState<number | null>(null)
  const [notes, setNotes] = useState<string[]>([])
  const [draft, setDraft] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const task = code.find((item) => item.id === id) ?? code[0]
  const next = () => box.current?.scrollBy({ top: box.current.clientHeight, behavior: 'smooth' })
  const line = mark === null ? null : hunks[page]?.lines[mark]
  const place = [hunks[page]?.file, line?.no].filter(Boolean).join(':')

  return (
    <div className="m-dark flex h-full flex-col bg-[#16151d]">
      <NavBar
        title={task.project}
        note={task.branch}
        right={
          <IconButton
            icon={SquareTerminal}
            label="Terminal"
            onClick={() => push('terminal', 'mac')}
          />
        }
      />
      <div
        className="flex gap-1.5 px-5 py-2"
        aria-label={`Perubahan ${String(page + 1)}`}
        role="img"
      >
        {hunks.map((hunk, i) => (
          <span
            key={hunk.file}
            className={clsx(
              'h-1 flex-1 rounded-full',
              okay.includes(i) ? 'bg-[#7ee2a8]' : i === page ? 'bg-white' : 'bg-white/25',
            )}
          />
        ))}
      </div>
      <div
        ref={box}
        onScroll={({ currentTarget: el }) => {
          const now = Math.round(el.scrollTop / el.clientHeight)

          if (now !== page) {
            setPage(now)
            setMark(null)
            setDraft(null)
          }
        }}
        className="m-scroll min-h-0 grow snap-y snap-mandatory overflow-y-auto"
      >
        {hunks.map((hunk, i) => (
          <HunkPage
            key={hunk.file}
            hunk={hunk}
            marked={i === page ? mark : null}
            onMark={setMark}
          />
        ))}
        <Done seen={okay.length} notes={notes} id={task.id} />
      </div>
      {/* Keeps its height on the last page, so the snapped pages never change size. */}
      <div
        className={clsx(
          'px-4 pb-[calc(var(--m-bottom)+6px)] pt-2',
          page >= hunks.length && 'invisible',
        )}
      >
        {draft === null ? (
          <div className="flex gap-2.5">
            <BigButton tone="quiet" className="flex-1" onClick={() => setDraft('')}>
              <MessageSquare size={20} aria-hidden />{' '}
              {line ? `Baris ${String(line.no)}` : 'Komentar'}
            </BigButton>
            <BigButton
              className="flex-1"
              onClick={() => {
                setOkay((now) => [...new Set([...now, page])])
                next()
              }}
            >
              <Check size={20} aria-hidden /> Oke
            </BigButton>
          </div>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (draft.trim()) setNotes((now) => [...now, `${place} ${draft.trim()}`])
              setDraft(null)
              setMark(null)
            }}
          >
            <input
              ref={(element) => element?.focus({ preventScroll: true })}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label="Komentar"
              placeholder={line ? `Tentang baris ${String(line.no)}` : 'Tulis komentar'}
              className="min-h-[52px] min-w-0 grow rounded-[16px] bg-surface-sunken px-4 text-[17px] text-primary placeholder:text-tertiary"
            />
            <button
              type="submit"
              className="m-press min-h-[52px] rounded-[16px] bg-action-primary px-5 text-[17px] font-semibold text-inverse"
            >
              Simpan
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
