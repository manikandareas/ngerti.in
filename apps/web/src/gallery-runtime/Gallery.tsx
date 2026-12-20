import clsx from 'clsx'
import {
  Check,
  CodeXml,
  Link2,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  RotateCcw,
  Sun,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { Guide } from './Guide'
import { link, reset, readRoute, componentName } from './journeys'
import { Navigation } from './Navigation'
import { Redesign } from './redesign/Redesign'

const iconButton =
  'size-8 rounded-lg text-secondary hover:bg-state-hover hover:text-main inline-grid place-items-center shrink-0'

function useCopyStatus() {
  const [copyStatus, setCopyStatus] = useState('')

  useEffect(() => {
    if (!copyStatus) return
    const timer = setTimeout(() => setCopyStatus(''), 1800)

    return () => clearTimeout(timer)
  }, [copyStatus])

  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopyStatus('Tersalin')
    } catch {
      setCopyStatus('Salin URL di bilah alamat')
    }
  }

  return [copyStatus, setCopyStatus, copy] as const
}

function Modes({ route }: { route: ReturnType<typeof readRoute> }) {
  const { journey, current, redesign } = route

  return (
    <div className="flex items-center rounded-lg bg-surface-sunken p-0.5 text-xs font-medium">
      {['Aktual', 'Redesign'].map((label, index) => {
        const selected = redesign === Boolean(index)
        const variant =
          route.state === Object.keys(current.states ?? {})[0] ? undefined : route.state

        return (
          <a
            key={label}
            href={link(
              journey.id,
              route.index,
              current.states ? variant : undefined,
              Boolean(index),
            )}
            aria-current={selected ? 'page' : undefined}
            className={clsx(
              'rounded-md px-2.5 py-1.5 transition-colors sm:px-4',
              selected ? 'bg-surface-raised shadow-sm' : 'text-tertiary hover:text-main',
            )}
          >
            {label}
          </a>
        )
      })}
    </div>
  )
}

export function Gallery() {
  const [hash, setHash] = useState(location.hash)
  const [dark, setDark] = useState(false)
  const [menu, setMenu] = useState(false)
  const [wide, setWide] = useState(false)
  const [copyStatus, setCopyStatus, copy] = useCopyStatus()
  const [loading, setLoading] = useState(true)
  const route = readRoute(hash)
  const { journey, redesign } = route
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const update = () => {
      setHash(location.hash)
      setCopyStatus('')
    }
    const ready = () => setLoading(false)
    const refresh = () => setRevision((value) => value + 1)
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenu(false)
        setWide(false)
      }
    }

    window.addEventListener('hashchange', update)
    window.addEventListener('runtime-follow', update)
    window.addEventListener('runtime-ready', ready)
    window.addEventListener('runtime-reset', refresh)
    window.addEventListener('keydown', escape)

    return () => {
      window.removeEventListener('hashchange', update)
      window.removeEventListener('runtime-follow', update)
      window.removeEventListener('runtime-ready', ready)
      window.removeEventListener('runtime-reset', refresh)
      window.removeEventListener('keydown', escape)
    }
  }, [setCopyStatus])

  const theme = dark ? 'Paper' : 'Ink'
  const expand = wide ? 'Tampilkan navigasi' : 'Perbesar pratinjau'

  return (
    <div className="flex h-dvh flex-col bg-surface-canvas text-main">
      <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-line-control bg-surface-sheet px-3 sm:px-5">
        <button
          className={clsx(iconButton, !wide && 'md:hidden')}
          aria-label="Daftar alur"
          aria-expanded={menu}
          onClick={() => (wide ? setWide(false) : setMenu(!menu))}
        >
          <PanelLeft size={17} />
        </button>
        <img src="/favicon.svg" className="hidden size-7 sm:block" alt="Ngertiin" />
        <h1 className="mr-auto truncate text-[15px] font-semibold tracking-tight sm:ml-1">
          Galeri runtime
        </h1>
        <Modes route={route} />
        <div className="mx-1 hidden h-5 w-px bg-line-control sm:block" />
        <button
          className={iconButton}
          aria-label={`Ganti ke ${theme}`}
          title={theme}
          onClick={() => {
            document.documentElement.classList.toggle('light', dark)
            setDark(!dark)
            window.dispatchEvent(new Event('runtime-theme'))
          }}
        >
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <button
          className={clsx(iconButton, 'hidden sm:inline-grid')}
          title={copyStatus || 'Salin tautan langkah'}
          aria-label="Salin tautan langkah"
          onClick={() => void copy()}
        >
          {copyStatus === 'Tersalin' ? (
            <Check size={17} className="text-status-success" />
          ) : (
            <Link2 size={17} />
          )}
        </button>
        {copyStatus && (
          <span
            role="status"
            className="absolute right-4 top-12 z-30 rounded-lg bg-action-primary px-3 py-1.5 text-xs text-inverse"
          >
            {copyStatus}
          </span>
        )}
      </header>

      <div className="relative flex min-h-0 flex-1">
        {!wide && (
          <Navigation
            redesign={redesign}
            menu={menu}
            selected={journey.id}
            close={() => setMenu(false)}
          />
        )}

        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto p-3 sm:px-6 sm:pt-5 lg:px-8">
          <div className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col">
            <Guide route={route} />
            <section className="relative flex min-h-[440px] flex-1 overflow-hidden rounded-xl border border-line-control bg-surface-sheet shadow-sm">
              {redesign ? (
                <Redesign key={`${journey.id}-${String(revision)}`} route={route} dark={dark} />
              ) : (
                <iframe
                  allow="microphone 'none'; camera 'none'"
                  title="Pratinjau runtime"
                  src="?preview"
                  className="absolute inset-0 size-full border-0"
                />
              )}
              {!redesign && loading && (
                <div className="absolute inset-0 grid place-items-center bg-surface-sheet text-sm text-secondary">
                  Memuat komponen…
                </div>
              )}
            </section>
            <footer className="flex min-h-11 items-center gap-1 text-xs text-tertiary">
              <span className="mr-auto">
                {redesign
                  ? 'Prototipe interaktif · Data contoh'
                  : 'Simulasi lokal · Gunakan data contoh'}
              </span>
              <span className="mr-3 hidden items-center gap-2 font-mono text-[11px] lg:flex">
                <CodeXml size={14} />
                {componentName(route)}
              </span>
              <button
                className={iconButton}
                aria-label="Muat ulang langkah"
                title="Muat ulang langkah"
                onClick={reset}
              >
                <RotateCcw size={15} />
              </button>
              <button
                className={clsx(iconButton, 'hidden md:inline-grid')}
                aria-label={expand}
                title={expand}
                onClick={() => setWide(!wide)}
              >
                {wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            </footer>
          </div>
        </main>
      </div>
    </div>
  )
}
