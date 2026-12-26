import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  Link2,
  Menu,
  Moon,
  RotateCcw,
  Route,
  Search,
  Sun,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { groups, journeys, screens, lookup } from './catalog'

type Controls = {
  screen: string
  journey: (typeof journeys)[number] | undefined
  setMenu: (open: boolean) => void
}
type NavProps = Controls & {
  search: string
  setSearch: (value: string) => void
  choose: (id: string) => void
  start: (id: string) => void
  index: number
}
export function Navigation({
  screen,
  journey,
  setMenu,
  search,
  setSearch,
  choose,
  start,
  index,
}: NavProps) {
  const nav = useRef<HTMLElement>(null)
  const query = search.trim().toLowerCase()
  const filtered = screens.filter((s) =>
    [s.label, s.group, s.id, s.kind].join(' ').toLowerCase().includes(query),
  )
  const items = journey ? journey.steps.map(lookup) : filtered

  useEffect(() => {
    const selected = nav.current?.querySelector('[aria-current="page"]')
    const group = selected?.closest('details')

    if (group) group.open = true
    selected?.scrollIntoView({ block: 'nearest' })
  }, [screen, journey])

  return (
    <aside>
      <div className="mg-brand">
        <img src="/favicon.svg" alt="" />
        <strong>Ngertiin</strong>
        <span>Mobile</span>
        <button className="mg-mobile" onClick={() => setMenu(false)} aria-label="Tutup">
          <X />
        </button>
      </div>
      <div className="mg-modes mg-toggle">
        <button aria-pressed={!journey} onClick={() => start('')}>
          <LayoutGrid />
          Galeri
        </button>
        <button
          aria-pressed={Boolean(journey)}
          onClick={() => start(journey?.id ?? journeys[0].id)}
        >
          <Route />
          Journey
        </button>
      </div>
      {journey ? (
        <label className="mg-journey">
          Pilih journey
          <select value={journey.id} onChange={(e) => start(e.target.value)}>
            {journeys.map((j) => (
              <option key={j.id} value={j.id}>
                {j.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label className="mg-find">
          <Search />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari layar atau sheet…"
            aria-label="Cari layar atau sheet"
          />
        </label>
      )}
      <nav ref={nav} aria-label={journey ? 'Langkah journey' : 'Daftar tampilan'}>
        {journey ? (
          <div className="mg-steps">
            {items.map((s, i) => (
              <button
                key={s.id}
                aria-current={screen === s.id ? 'page' : undefined}
                onClick={() => choose(s.id)}
              >
                <b>{i < index ? <Check /> : i + 1}</b>
                {s.label}
              </button>
            ))}
          </div>
        ) : (
          Object.keys(groups).map((group) => {
            const rows = items.filter((s) => s.group === group)

            if (!rows.length) return null

            return (
              <details key={group + query} open>
                <summary>
                  <ChevronDown />
                  {group}
                  <small>{rows.length}</small>
                </summary>
                {rows.map((s) => (
                  <button
                    key={s.id}
                    aria-current={screen === s.id ? 'page' : undefined}
                    onClick={() => choose(s.id)}
                  >
                    {s.label}
                    {s.kind && <small>{s.kind}</small>}
                  </button>
                ))}
              </details>
            )
          })
        )}
        {!items.length && <p>Tidak ada tampilan yang cocok.</p>}
      </nav>
      <footer>
        <span>{screens.length} tampilan</span>
        <a href="/gallery-mobile-prototype.html">
          Prototipe lama <ArrowUpRight />
        </a>
      </footer>
    </aside>
  )
}

type ToolbarProps = Controls & {
  os: string
  theme: string
  view: string
  change: (update: { theme?: string; os?: string; view?: string }, replace: boolean) => void
  refresh: () => void
  setError: (text: string) => void
}
export function Toolbar({
  screen,
  journey,
  setMenu,
  os,
  theme,
  view,
  change,
  refresh,
  setError,
}: ToolbarProps) {
  const current = lookup(screen)
  const [copied, setCopied] = useState(false)

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch {
      setError('Tautan belum tersalin. Salin alamat dari browser.')
    }
  }

  return (
    <header>
      <button className="mg-mobile" aria-label="Buka navigasi" onClick={() => setMenu(true)}>
        <Menu />
      </button>
      <div className="mg-title">
        <span>{journey?.name ?? current.group}</span>
        <ChevronRight />
        <h1>{current.label}</h1>
      </div>
      <div className="mg-toggle">
        {['ios', 'android'].map((value) => (
          <button
            key={value}
            aria-pressed={os === value}
            onClick={() => change({ os: value }, true)}
          >
            {value === 'ios' ? 'iOS' : 'Android'}
          </button>
        ))}
      </div>
      <div className="mg-toggle">
        {['light', 'dark'].map((value) => (
          <button
            key={value}
            aria-pressed={theme === value}
            onClick={() => change({ theme: value }, true)}
            aria-label={value === 'light' ? 'Paper' : 'Ink'}
          >
            {value === 'light' ? <Sun /> : <Moon />}
            <span>{value === 'light' ? 'Paper' : 'Ink'}</span>
          </button>
        ))}
      </div>
      <select
        className="mg-view"
        aria-label="Mode pratinjau"
        value={view}
        onChange={(e) => change({ view: e.target.value }, true)}
      >
        <option value="both">Bandingkan</option>
        <option value="actual">Aktual</option>
        <option value="redesign">Redesign</option>
      </select>
      <div className="mg-tools">
        <button
          title="Muat ulang pratinjau"
          onClick={() => {
            refresh()
            setError('')
          }}
        >
          <RotateCcw />
        </button>
        <button title="Salin tautan" onClick={() => void copyLink()}>
          {copied ? <Check /> : <Link2 />}
        </button>
      </div>
    </header>
  )
}
