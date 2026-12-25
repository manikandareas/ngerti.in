// A shell on the computer, with the keys a phone keyboard lacks.
import clsx from 'clsx'
import { ArrowBigUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { NavBar } from './kit'

const replies: Record<string, string[]> = {
  'git status': [
    'On branch fix/mic-permission',
    '3 files changed, 31 insertions(+), 8 deletions(-)',
  ],
  'bun run test': [
    '✓ permissions.test.ts (12)',
    '✓ onboarding.test.ts (29)',
    '214 lolos dalam 8,4 detik',
  ],
  ls: ['apps  docs  packages  package.json  README.md'],
}
const keys = ['esc', 'tab', 'ctrl', '/', '|', '-', '~']

export function Terminal() {
  const [lines, setLines] = useState(['ngerti.in on fix/mic-permission'])
  const [draft, setDraft] = useState('')
  const [ctrl, setCtrl] = useState(false)
  const [history, setHistory] = useState<string[]>([])
  const out = useRef<HTMLDivElement>(null)

  useEffect(() => {
    out.current?.scrollTo({ top: out.current.scrollHeight })
  }, [lines])

  function run(command: string) {
    const text = command.trim()

    if (!text) return
    setLines((now) =>
      text === 'clear'
        ? []
        : [
            ...now,
            `$ ${text}`,
            ...(replies[text] ?? [`${text}: contoh ini hanya mengenal tiga perintah di bawah`]),
          ],
    )
    setHistory((now) => [...now, text])
    setDraft('')
  }
  function press(key: string) {
    if (key === 'ctrl') setCtrl(!ctrl)
    else if (key === 'esc') setDraft('')
    else if (key === 'tab')
      setDraft(Object.keys(replies).find((item) => item.startsWith(draft)) ?? draft)
    else setDraft(draft + key)
  }

  return (
    <div className="m-dark flex h-full flex-col bg-[#0f0e14] text-[#e9e6f7]">
      <NavBar title="Terminal" note="MacBook Andra" />
      <div
        ref={out}
        className="m-scroll grow overflow-y-auto px-4 py-3 font-mono text-[14px] leading-[1.65]"
        aria-live="polite"
      >
        {lines.map((line, i) => (
          <p
            key={`${String(i)}${line}`}
            className={clsx('break-words', line.startsWith('$') && 'mt-2 text-white')}
          >
            {line}
          </p>
        ))}
      </div>
      <form
        className="flex items-center gap-2 px-4 pb-2 font-mono text-[16px]"
        onSubmit={(event) => {
          event.preventDefault()
          run(draft)
        }}
      >
        <span className="text-accent-primary" aria-hidden>
          $
        </span>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          aria-label="Perintah"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="min-h-11 min-w-0 grow bg-transparent text-white caret-accent-primary"
        />
        <button
          type="submit"
          className="m-press min-h-11 rounded-[12px] bg-accent-primary px-4 font-sans text-[15px] font-semibold text-onattention"
        >
          Jalankan
        </button>
      </form>
      <div className="m-scroll flex shrink-0 gap-2 overflow-x-auto px-4 pb-2">
        {Object.keys(replies).map((command) => (
          <button
            key={command}
            type="button"
            onClick={() => run(command)}
            className="m-press min-h-11 whitespace-nowrap rounded-full bg-white/10 px-4 font-mono text-[14px]"
          >
            {command}
          </button>
        ))}
      </div>
      <div className="flex gap-1.5 bg-[#1f1d29] px-2 pb-[calc(var(--m-bottom)+2px)] pt-2">
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === 'ctrl' ? ctrl : undefined}
            onClick={() => press(key)}
            className="m-press min-h-11 flex-1 rounded-[10px] bg-white/10 font-mono text-[14px] aria-pressed:bg-accent-primary aria-pressed:text-onattention"
          >
            {key}
          </button>
        ))}
        <button
          type="button"
          aria-label="Perintah sebelumnya"
          onClick={() => setDraft(history.at(-1) ?? '')}
          className="m-press grid min-h-11 flex-1 place-items-center rounded-[10px] bg-white/10"
        >
          <ArrowBigUp size={18} aria-hidden />
        </button>
      </div>
    </div>
  )
}
