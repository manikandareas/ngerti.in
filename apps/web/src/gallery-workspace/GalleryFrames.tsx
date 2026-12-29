import { Maximize2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { option, sidebarWidth, frameUrl } from './options'

import type { Design, Section } from './options'

function letter(key: Design) {
  return key === 'actual' ? '' : key.toUpperCase()
}

export function GalleryFrames({
  view,
  shown,
  theme,
  state,
  expand,
}: {
  view: Section
  shown: readonly Design[]
  theme: string
  state: string
  expand: (key: Design) => void
}) {
  const all = view === 'sidebar'

  return (
    <div className="flex min-h-0 flex-1 gap-4 overflow-auto px-4 pt-3 sm:px-6">
      {shown.map((key) => (
        <section
          key={key}
          className={
            all
              ? 'mx-auto flex min-h-0 shrink-0 flex-col items-center'
              : 'flex min-h-0 min-w-[350px] flex-1 flex-col'
          }
        >
          {shown.length > 1 && (
            <button
              className="mb-2 flex w-full items-center justify-between gap-4 rounded px-1 py-1 text-left font-medium hover:text-link"
              onClick={() => expand(key)}
              title="Lihat ukuran penuh"
            >
              <span>
                {letter(key)} {option(key, view).name}
              </span>
              {all && (
                <span className="ml-auto text-[11px] font-normal tabular-nums text-tertiary">
                  {sidebarWidth(key)} px
                </span>
              )}
              <Maximize2 size={13} />
            </button>
          )}
          <Frame view={view} value={key} theme={theme} state={state} />
        </section>
      ))}
    </div>
  )
}

function Frame({
  view,
  value,
  theme,
  state,
}: {
  view: Section
  value: Design
  theme: string
  state: string
}) {
  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const sidebar = view === 'sidebar'

  useLayoutEffect(() => {
    const host = container.current

    if (!host) return
    const resize = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))

    resize.observe(host)

    return () => resize.disconnect()
  }, [])
  const minWidth = view === 'workspace' ? 1050 : 740
  const scale = sidebar || !width ? 1 : Math.min(1, width / minWidth)

  return (
    <div
      ref={container}
      style={sidebar ? { width: sidebarWidth(value) + 2 } : undefined}
      className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-line-control bg-surface-canvas shadow-sm"
    >
      <iframe
        className="absolute inset-0 origin-top-left border-none"
        title={option(value, view).name}
        src={frameUrl(value, view, theme, state)}
        style={{
          width: `${String(100 / scale)}%`,
          height: `${String(100 / scale)}%`,
          transform: `scale(${String(scale)})`,
        }}
      />
    </div>
  )
}
