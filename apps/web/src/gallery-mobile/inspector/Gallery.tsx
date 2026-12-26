import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState, useRef, useEffect } from 'react'

import { journeys, screens, lookup, counterpart, actualLabel } from './catalog'
import { Navigation, Toolbar } from './controls'

type PreviewMessage = {
  mounted?: boolean
  gallery?: boolean
  error?: string
  theme?: string
  answered?: boolean
  option?: number
  back?: boolean
  screen?: string
}
const routes = new Map([
  ['office', 'home'],
  ['empty', 'welcome'],
  ['kiko', 'task'],
  ['chart', 'task'],
  ['export', 'task'],
  ['chat', 'mochi'],
  ['analysis', 'aria'],
])

function locationState() {
  const q = new URLSearchParams(location.search)
  const journey = journeys.find((j) => j.id === q.get('journey'))
  const view = q.get('view')
  const screen =
    screens.find((s) => s.id === q.get('screen') && (!journey || journey.steps.includes(s.id)))
      ?.id ??
    journey?.steps[0] ??
    'home'

  return {
    screen,
    journey: journey?.id ?? '',
    option: q.get('option') ?? '1',
    os: q.get('os') === 'android' ? 'android' : 'ios',
    theme: ['light', 'paper'].includes(q.get('theme') ?? '') ? 'light' : 'dark',
    view: view === 'actual' || view === 'redesign' ? view : 'both',
  }
}
type State = ReturnType<typeof locationState>

function usePreview(onMessage: (data: PreviewMessage) => void, onPop: () => void, state: State) {
  const { view } = state
  const frame = useRef<HTMLIFrameElement>(null)
  const proposal = useRef<HTMLIFrameElement>(null)
  const stage = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      const scale = Math.min(1, (width - 16) / 404, (height - 48) / 858)

      stage.current?.parentElement?.style.setProperty('--scale', String(Math.max(0.48, scale)))
    })

    if (stage.current) observer.observe(stage.current)

    return () => observer.disconnect()
  }, [view])
  const sync = () =>
    proposal.current?.contentWindow?.postMessage({ preview: state }, location.origin)

  useEffect(() => {
    proposal.current?.contentWindow?.postMessage({ preview: state }, location.origin)
  }, [state])
  useEffect(() => {
    const receive = (e: MessageEvent<PreviewMessage | null>) => {
      const known = [frame.current, proposal.current].some(
        (el) => el && Object.is(e.source, el.contentWindow),
      )

      if (!known || e.origin !== location.origin || !e.data?.gallery) return
      if (e.data.mounted) sync()
      else onMessage(e.data)
    }

    window.addEventListener('message', receive)
    window.addEventListener('popstate', onPop)

    return () => {
      window.removeEventListener('message', receive)
      window.removeEventListener('popstate', onPop)
    }
  })

  return { frame, proposal, stage, sync }
}

export function Gallery() {
  const [state, setState] = useState(locationState)
  const { screen, os, theme, view } = state
  const actual = counterpart[screen] ?? screen
  const journey = journeys.find((j) => j.id === state.journey)
  const current = lookup(screen)
  const sequence = journey?.steps ?? screens.map((s) => s.id)
  const index = sequence.indexOf(screen)
  const [search, setSearch] = useState('')
  const [menu, setMenu] = useState(false)
  const [version, reset] = useState(0)
  const [error, setError] = useState('')

  function change(update: Partial<State>, replace = false) {
    const next = { ...state, ...update }
    const q = new URLSearchParams(next)

    if (next.view === 'both') q.delete('view')
    if (!next.journey) q.delete('journey')
    if (next.option === '1') q.delete('option')
    history[replace ? 'replaceState' : 'pushState'](
      replace ? history.state : { gallery: true },
      '',
      `?${q}`,
    )
    setState(next)
    setMenu(false)
    setError('')
  }
  function choose(id: string) {
    if (id === screen) {
      reset((n) => n + 1)
      setError('')
      setMenu(false)

      return
    }
    change({ screen: id, journey: journey?.steps.includes(id) ? journey.id : '' })
  }
  function start(id: string) {
    const flow = journeys.find((j) => j.id === id)

    setSearch('')
    if (id === journey?.id) reset((n) => n + 1)

    change({ journey: id, option: '1', screen: flow?.steps[0] ?? screen })
  }
  function back() {
    const previous = history.state as { gallery?: boolean } | null

    if (previous?.gallery) history.back()
    else choose(journey && index > 0 ? sequence[index - 1] : 'home')
  }
  const { frame, proposal, stage, sync } = usePreview(
    (data) => {
      if (data.error) return setError(data.error)
      if (data.theme === 'light' || data.theme === 'dark')
        return change({ theme: data.theme }, true)
      if (data.answered)
        return change({
          screen: 'cleared',
          journey: state.journey === 'task' ? 'task' : '',
          option: String(data.option ?? 1),
        })
      if (data.back) return back()
      if (data.screen === 'result' && typeof data.option === 'number')
        return change({ screen: 'result', option: String(data.option) })
      if (!data.screen) return
      const destination = routes.get(data.screen) ?? data.screen

      if (screens.some((s) => s.id === destination)) {
        setSearch('')
        choose(destination)
      }
    },
    () => {
      setState(locationState())
      setError('')
    },
    state,
  )
  const prev = () => choose(sequence[index - 1])
  const next = () =>
    journey && index === sequence.length - 1
      ? start(journey.id)
      : choose(sequence[(index + 1) % sequence.length])

  return (
    <div className="mg" data-menu={menu}>
      {menu && (
        <button className="mg-shade" onClick={() => setMenu(false)} aria-label="Tutup navigasi" />
      )}
      <Navigation {...{ screen, journey, setMenu, search, setSearch, choose, start, index }} />
      <main>
        <Toolbar
          {...{ screen, journey, setMenu, os, theme, view, change, setError }}
          refresh={() => reset(version + 1)}
        />
        <div className="mg-canvas" data-view={view}>
          <div className="mg-pair">
            {view !== 'redesign' && (
              <div className="mg-stage" ref={stage}>
                <section>
                  <div className="mg-label">
                    <i /> Aktual{' '}
                    <span>{actual === screen ? '390 × 844' : actualLabel(actual)}</span>
                  </div>
                  <div className="mg-phone">
                    <iframe
                      key={[screen, os, theme, state.journey, version].join('-')}
                      ref={frame}
                      src={`/_mobile-gallery/frame.html?${new URLSearchParams({ screen: actual, pair: screen, os, theme, journey: state.journey, option: state.option })}`}
                      title={`Aktual — ${actualLabel(actual)}`}
                    />
                  </div>
                </section>
              </div>
            )}
            {view !== 'actual' && (
              <div className="mg-stage mg-proposal" ref={view === 'redesign' ? stage : undefined}>
                <section>
                  <div className="mg-label">
                    <i /> Redesign <span>{current.label}</span>
                  </div>
                  <div className="mg-phone">
                    <iframe
                      key={[os, theme, version, state.journey].join('-')}
                      ref={proposal}
                      onLoad={sync}
                      src={`/_mobile-gallery/frame.html?design=next&os=${os}&theme=${theme}`}
                      title={`Redesign — ${current.label}`}
                    />
                  </div>
                </section>
              </div>
            )}
          </div>
          {error && <output role="alert">{error}</output>}
        </div>
        <Pager
          index={index}
          count={sequence.length}
          guided={Boolean(journey)}
          prev={prev}
          next={next}
        />
      </main>
    </div>
  )
}

function Pager({
  index,
  count,
  guided,
  prev,
  next,
}: {
  index: number
  count: number
  guided: boolean
  prev: () => void
  next: () => void
}) {
  return (
    <div className="mg-bottom">
      <span className="mg-data">Data contoh · Pratinjau web</span>
      <div className="mg-pager">
        <button onClick={prev} disabled={!index} aria-label="Sebelumnya">
          {guided ? (
            <>
              <ArrowLeft />
              Kembali
            </>
          ) : (
            <ChevronLeft />
          )}
        </button>
        <span>
          {guided ? 'Langkah ' : ''}
          {index + 1} / {count}
        </span>
        <button
          className={guided ? 'mg-next' : ''}
          onClick={next}
          aria-label={index === count - 1 ? 'Ulangi' : 'Berikutnya'}
        >
          {guided ? (
            <>
              {index === count - 1 ? 'Ulangi' : 'Berikutnya'}
              <ArrowRight />
            </>
          ) : (
            <ChevronRight />
          )}
        </button>
      </div>
    </div>
  )
}
