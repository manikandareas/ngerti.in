// The desk around the phone: pick a screen, a platform, a theme, or see them all at once.
import clsx from 'clsx'
import {
  ArrowLeft,
  ArrowRight,
  LayoutGrid,
  Moon,
  RotateCcw,
  Smartphone,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useState } from 'react'

import { ThemeContext } from '../hooks/useTheme'

import { screens } from './catalog'
import { Phone } from './Phone'
import { Rail, Stage, Wall } from './Stage'
import { read, save } from './view'

import type { View } from './view'
import type { LucideIcon } from 'lucide-react'

const narrow = window.matchMedia('(max-width: 640px)')

function Tool({
  icon: Icon,
  label,
  onClick,
  on,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  on?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-secondary hover:bg-state-hover hover:text-primary aria-pressed:bg-state-selected aria-pressed:text-primary"
    >
      <Icon size={18} strokeWidth={1.8} aria-hidden />
    </button>
  )
}

export function Gallery() {
  const [view, setView] = useState(read)
  const [revision, setRevision] = useState(0)
  const [phoneSized, setPhoneSized] = useState(narrow.matches)
  const theme = view.dark ? 'dark' : 'light'
  const index = screens.findIndex((item) => item.key === view.screen)
  const change = (patch: Partial<View>) => {
    const next = { ...view, ...patch }

    save(next)
    setView(next)
  }
  const open = (screen: string) => {
    change({ screen, wall: false })
    setRevision((now) => now + 1)
  }
  const step = (by: number) => open(screens[(index + by + screens.length) % screens.length].key)

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('light', !view.dark)
  }, [view.dark])
  useEffect(() => {
    const sync = () => setPhoneSized(narrow.matches)

    narrow.addEventListener('change', sync)

    return () => narrow.removeEventListener('change', sync)
  }, [])

  return (
    <ThemeContext.Provider
      value={{
        preference: theme,
        resolved: theme,
        setPreference: (next) => change({ dark: next === 'dark' }),
      }}
    >
      {phoneSized ? (
        <Phone
          key={view.screen}
          start={screens[index].start}
          os={view.os}
          online={!view.offline}
          bare
        />
      ) : (
        <div className="grid h-dvh grid-rows-[56px_minmax(0,1fr)] bg-surface-canvas">
          <header className="flex items-center gap-1 px-5">
            <img src="/favicon.svg" alt="" className="size-7 rounded-lg" />
            <h1 className="ml-1.5 text-[16px] font-semibold text-primary">Ngertiin Mobile</h1>
            <span className="ml-2 hidden text-[14px] text-tertiary min-[900px]:inline">
              Prototipe, data contoh
            </span>
            <span className="grow" />
            {!view.wall && (
              <>
                <Tool icon={ArrowLeft} label="Layar sebelumnya" onClick={() => step(-1)} />
                <Tool icon={ArrowRight} label="Layar berikutnya" onClick={() => step(1)} />
                <Tool
                  icon={RotateCcw}
                  label="Ulangi layar"
                  onClick={() => setRevision((now) => now + 1)}
                />
              </>
            )}
            <div
              role="radiogroup"
              aria-label="Platform"
              className="mx-2 flex rounded-[10px] bg-surface-sunken p-0.5"
            >
              {(['ios', 'android'] as const).map((os) => (
                <button
                  key={os}
                  type="button"
                  role="radio"
                  aria-checked={view.os === os}
                  onClick={() => change({ os })}
                  className={clsx(
                    'min-h-8 rounded-lg px-3 text-[14px]',
                    view.os === os
                      ? 'bg-surface-raised font-medium text-primary shadow-sm'
                      : 'text-secondary',
                  )}
                >
                  {os === 'ios' ? 'iOS' : 'Android'}
                </button>
              ))}
            </div>
            <Tool
              icon={view.offline ? WifiOff : Wifi}
              label={view.offline ? 'Sambungkan lagi' : 'Coba saat offline'}
              on={view.offline}
              onClick={() => change({ offline: !view.offline })}
            />
            <Tool
              icon={view.dark ? Sun : Moon}
              label={view.dark ? 'Paper' : 'Ink'}
              onClick={() => change({ dark: !view.dark })}
            />
            <Tool
              icon={view.wall ? Smartphone : LayoutGrid}
              label={view.wall ? 'Satu ponsel' : 'Semua layar'}
              onClick={() => change({ wall: !view.wall })}
            />
          </header>
          <div className="flex min-h-0">
            <Rail view={view} open={open} />
            <main className="grid min-h-0 min-w-0 grow">
              {view.wall ? (
                <Wall view={view} open={open} />
              ) : (
                <Stage view={view} revision={revision} />
              )}
            </main>
          </div>
        </div>
      )}
    </ThemeContext.Provider>
  )
}
