import { ArrowUpRight, Clock3, Pencil, RotateCcw } from 'lucide-react'
import { useState } from 'react'

import { Face, Preview } from './Art'
import { PixelIcon } from '../components/agent/panel/DecisionIcon'
import { ExtraFields } from './ExtraFields'
import { samples } from './samples'

const draft =
  'Hi Rani, thanks for confirming. See you in the presentation room on Thursday at 10 AM!'

export function Example({
  index,
  openChat,
  chat,
  result,
  setResult,
}: {
  index: number
  openChat: () => void
  chat: boolean
  result: string
  setResult: (value: string) => void
}) {
  const item = samples[index]
  const { kind } = item
  const defaults: Record<string, number[]> = { visual: [0], files: [0, 1] }
  const [selected, setSelected] = useState<number[]>(defaults[kind] ?? [])
  const [extra, setExtra] = useState('')
  const [custom, setCustom] = useState(false)
  const [words, setWords] = useState(kind === 'email' ? draft : '')
  const [snooze, setSnooze] = useState(false)
  const compactReply = !chat && kind === 'note'
  const written = custom || (chat && kind === 'note') || kind === 'email'
  const answers: Record<string, string> = {
    form: extra.split(' · ').filter(Boolean).length === 2 ? extra : '',
    plan: 'Plan approved',
    connect: 'Notion connected in this demo',
    personal: extra,
    secret: 'Sample key selected',
    login: 'Demo sign-in complete',
  }
  const answer = written
    ? words.trim()
    : (answers[kind] ?? selected.map((i) => item.options[i]).join(', '))
  const author = (
    <div className="author">
      <Face bot={item.bot} />
      <b>{item.bot}</b>
      <span>·</span>
      {item.source}
    </div>
  )

  return (
    <section className={`sample ${kind}`}>
      {chat && <p className="bubble">{item.message}</p>}
      {chat ? (
        author
      ) : (
        <div className="byline">
          <button onClick={openChat} title="Open conversation">
            <Face bot={item.bot} />
            {item.source}
            <ArrowUpRight />
          </button>
          <span>·</span>
          {index < 4 ? 'Today' : 'Yesterday'}
          {!result && (
            <button
              className="close-question quiet"
              aria-label="Close question"
              title="Close question"
              onClick={() => {
                setSnooze(false)
                setResult('Question closed')
              }}
            >
              <PixelIcon name="close" />
            </button>
          )}
        </div>
      )}
      <article className={result ? 'answered' : ''}>
        {result ? (
          <div role="status">
            <h2>{item.title}</h2>
            <p className="receipt">{result}</p>
            <button className="quiet" onClick={() => setResult('')}>
              <RotateCcw />
              Undo
            </button>
          </div>
        ) : (
          <>
            <h2 className="question-title">
              <PixelIcon name="question" />
              {item.title}
            </h2>
            <p>{item.detail}</p>
            {kind === 'time' && (
              <div className="date">
                <b>Tomorrow</b>
                <span>30 min · WITA</span>
              </div>
            )}
            {item.options.length > 0 && (
              <div className="choices" role="group" aria-label={item.title}>
                {item.options.map((label, i) => {
                  const active = !custom && selected.includes(i)

                  return (
                    <button
                      key={label}
                      aria-pressed={active}
                      onClick={() => {
                        setCustom(false)
                        if (kind === 'quick') setResult(`Your choice · ${label}`)
                        else
                          setSelected(
                            kind !== 'files'
                              ? [i]
                              : active
                                ? selected.filter((n) => n !== i)
                                : [...selected, i],
                          )
                      }}
                    >
                      {kind === 'visual' && <Preview index={i} />}
                      {kind === 'files' && (
                        <span className="box">{active && <PixelIcon name="check" />}</span>
                      )}
                      {label}
                      {kind === 'files' && <small>{['PDF', 'XLSX', 'PDF'][i]}</small>}
                      {active && (kind === 'time' || kind === 'visual') && (
                        <PixelIcon name="check" className="tick" />
                      )}
                    </button>
                  )
                })}
              </div>
            )}
            {kind === 'email' && (
              <div className="mail">
                <b>Rani Putri</b>
                <span>rani@example.com</span>
              </div>
            )}
            <ExtraFields kind={kind} value={extra} onChange={setExtra} />
            {written && (
              <textarea
                aria-label={kind === 'email' ? 'Reply' : item.title}
                autoFocus={custom}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && custom) setCustom(false)
                }}
                rows={kind === 'email' ? 4 : 3}
                placeholder={
                  kind === 'note'
                    ? 'For example, spend less time writing reports…'
                    : 'Write your reply…'
                }
                value={words}
                onChange={(e) => setWords(e.target.value)}
              />
            )}
            <footer>
              {compactReply && (
                <button
                  className="quiet"
                  aria-expanded={custom}
                  aria-keyshortcuts={custom ? undefined : 'O'}
                  onClick={() => setCustom(!custom)}
                >
                  {custom ? (
                    'Cancel'
                  ) : (
                    <>
                      <kbd>O</kbd>
                      {words ? 'Resume draft' : 'Reply…'}
                    </>
                  )}
                </button>
              )}
              {item.options.length > 0 && kind !== 'files' && (
                <button className="quiet" aria-expanded={custom} onClick={() => setCustom(!custom)}>
                  {custom ? <PixelIcon name="close" /> : <Pencil />}
                  {custom ? 'Cancel' : 'Other…'}
                </button>
              )}
              {['plan', 'email', 'connect', 'personal', 'secret', 'login'].includes(kind) && (
                <button className="quiet" onClick={() => setResult('Declined')}>
                  Decline
                </button>
              )}
              {kind === 'plan' && (
                <button className="quiet" onClick={() => setCustom(!custom)}>
                  {custom ? 'Cancel' : 'Request changes'}
                </button>
              )}
              {!chat && (
                <button className="quiet" aria-expanded={snooze} onClick={() => setSnooze(!snooze)}>
                  <Clock3 /> Snooze
                </button>
              )}
              {((kind !== 'quick' && !compactReply) || custom) && (
                <button
                  className="primary"
                  disabled={!answer}
                  onClick={() =>
                    setResult(kind === 'email' ? 'Draft approved in this demo' : answer)
                  }
                >
                  {custom ? 'Send reply' : item.action}
                  {!custom && kind === 'files' && ` (${selected.length})`}
                  <PixelIcon name="arrow" />
                </button>
              )}
            </footer>
            {snooze && !chat && (
              <div className="later">
                {['In an hour', 'Tomorrow morning'].map((time) => (
                  <button
                    key={time}
                    onClick={() => {
                      setSnooze(false)
                      setResult(`Snoozed · ${time}`)
                    }}
                  >
                    {time}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </article>
    </section>
  )
}
