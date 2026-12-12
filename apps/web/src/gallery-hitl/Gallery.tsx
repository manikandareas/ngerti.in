import { ArrowLeft, Check, Clock3, Inbox, MessageCircle, Moon, RotateCcw, Sun } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { Face } from './Art'
import { PixelIcon } from '../components/agent/panel/DecisionIcon'
import { Example } from './Example'
import { samples } from './samples'
import { Select } from '../components/ui/decision-select'

const categories = ['All types', ...new Set(samples.map((item) => item.category))]

export function Gallery() {
  const [chat, setChat] = useState(false)
  const [dark, setDark] = useState(true)
  const [version, reset] = useState(0)
  const [filter, setFilter] = useState(categories[0])
  const [current, select] = useState(0)
  const [reading, setReading] = useState(false)
  const [results, update] = useState<Record<number, string>>({})
  const ids = useMemo(
    () =>
      samples
        .map((_, i) => i)
        .filter((i) => filter === categories[0] || samples[i].category === filter),
    [filter],
  )
  const position = ids.indexOf(current)
  const waiting = ids.filter((i) => !results[i]).length
  const activeRow = useRef<HTMLButtonElement>(null)
  const workspace = useRef<HTMLDivElement>(null)

  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'nearest' })
    workspace.current?.scrollTo(0, 0)
  }, [current, chat, reading])

  useEffect(() => {
    if (chat) return
    function navigate(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      )
        return
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          'textarea, input, [role=combobox], [role=listbox], [contenteditable=true]',
        )
      )
        return
      if (event.key === 'o') {
        const reply = workspace.current?.querySelector<HTMLButtonElement>(
          '.examples > div:not([hidden]) button[aria-keyshortcuts="O"]',
        )

        if (reply) {
          event.preventDefault()
          reply.click()
        }

        return
      }
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      const next = position + (event.key === 'ArrowDown' ? 1 : -1)

      if (next < 0 || next >= ids.length) return
      select(ids[next])
      if (document.activeElement?.closest('.rows'))
        requestAnimationFrame(() => activeRow.current?.focus())
    }
    window.addEventListener('keydown', navigate)

    return () => window.removeEventListener('keydown', navigate)
  }, [chat, ids, position])

  const picker = (
    <Select
      label="Question type"
      options={categories}
      value={filter}
      onValueChange={(category) => {
        setFilter(category)
        select(
          category === categories[0] ? 0 : samples.findIndex((item) => item.category === category),
        )
        setReading(false)
      }}
    />
  )

  return (
    <div className={dark ? 'gallery dark' : 'gallery'}>
      <header>
        <nav>
          <strong>
            <span className="mark" aria-hidden>
              ••
            </span>
            <span>Ngertiin</span>
          </strong>
          <div className="modes" role="group" aria-label="View">
            <button
              aria-pressed={!chat}
              onClick={() => {
                setChat(false)
                setReading(false)
              }}
            >
              <Inbox />
              Inbox
            </button>
            <button aria-pressed={chat} onClick={() => setChat(true)}>
              <MessageCircle />
              Chat
            </button>
          </div>
          <div className="tools">
            <button
              className="quiet"
              aria-label="Reset demo"
              title="Reset demo"
              onClick={() => {
                reset(version + 1)
                update({})
              }}
            >
              <RotateCcw />
              <span>Reset</span>
            </button>
            <button
              className="quiet"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
          </div>
        </nav>
      </header>
      <main className={chat ? 'chat' : 'inbox'} data-reading={reading}>
        {chat ? (
          <div className="intro">
            <h1>Conversations</h1>
            {picker}
          </div>
        ) : (
          <aside aria-label="Inbox">
            <div className="rows">
              {ids.map((i) => {
                const item = samples[i]
                const status = results[i]?.startsWith('Snoozed') ? (
                  <Clock3 aria-label="Snoozed" />
                ) : (
                  <Check aria-label="Done" />
                )

                return (
                  <button
                    key={item.kind}
                    ref={current === i ? activeRow : undefined}
                    aria-current={current === i}
                    onClick={() => {
                      select(i)
                      setReading(true)
                    }}
                  >
                    <span className="source">
                      <Face bot={item.bot} />
                      {item.source}
                      {results[i] && status}
                    </span>
                    <span className="subject" title={item.title}>
                      {item.title}
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="count">
              {picker}
              <span>{waiting ? `${waiting} pending` : 'Done'}</span>
            </div>
          </aside>
        )}
        <div className="workspace" ref={workspace}>
          {!chat && (
            <button className="back quiet" onClick={() => setReading(false)}>
              <ArrowLeft />
              Inbox
            </button>
          )}
          <div className="examples" key={version}>
            {samples.map((item, index) => (
              <div
                id={`example-${index}`}
                key={item.kind}
                hidden={chat ? !ids.includes(index) : index !== current}
              >
                <Example
                  index={index}
                  openChat={() => {
                    setChat(true)
                    requestAnimationFrame(() =>
                      document
                        .getElementById(`example-${index}`)
                        ?.scrollIntoView({ block: 'center' }),
                    )
                  }}
                  chat={chat}
                  result={results[index] ?? ''}
                  setResult={(value) => update((previous) => ({ ...previous, [index]: value }))}
                />
              </div>
            ))}
            {!chat && (
              <div className="stepper" role="group" aria-label="Question navigation">
                <button
                  aria-label="Previous question"
                  aria-keyshortcuts="ArrowUp"
                  disabled={position === 0}
                  onClick={() => select(ids[position - 1])}
                >
                  <PixelIcon name="arrow" className="up" />
                </button>
                <button
                  aria-label="Next question"
                  aria-keyshortcuts="ArrowDown"
                  disabled={position === ids.length - 1}
                  onClick={() => select(ids[position + 1])}
                >
                  <PixelIcon name="arrow" className="down" />
                </button>
                Navigate
              </div>
            )}
          </div>
          <p className="notice">Demo only · Your replies won’t be sent to the bot.</p>
        </div>
      </main>
    </div>
  )
}
