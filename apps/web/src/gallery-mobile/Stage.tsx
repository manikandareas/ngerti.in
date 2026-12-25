// The desk around the phone: pick a screen, a platform, a theme, or see them all at once.
import { useLayoutEffect, useRef, useState } from 'react'

import { groups, screens } from './catalog'
import { Phone } from './Phone'
import { FRAME } from './view'

import type { View } from './view'

export function Stage({ view, revision }: { view: View; revision: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.85)
  const screen = screens.find((item) => item.key === view.screen) ?? screens[0]

  useLayoutEffect(() => {
    const element = box.current

    if (!element) return
    const fit = () =>
      setScale(
        Math.min(1, (element.clientHeight - 32) / FRAME.h, (element.clientWidth - 24) / FRAME.w),
      )
    const observer = new ResizeObserver(fit)

    fit()
    observer.observe(element)

    return () => observer.disconnect()
  }, [])

  return (
    <div className="flex min-h-0 min-w-0">
      <div ref={box} className="grid min-w-0 grow place-items-center overflow-hidden">
        <div style={{ width: FRAME.w * scale, height: FRAME.h * scale }}>
          <div
            className="origin-top-left"
            style={{ width: FRAME.w, transform: `scale(${String(scale)})` }}
          >
            <Phone
              key={`${view.screen}-${view.os}-${String(revision)}`}
              start={screen.start}
              os={view.os}
              online={!view.offline}
              scale={scale}
            />
          </div>
        </div>
      </div>
      <aside className="hidden w-[300px] shrink-0 flex-col justify-center pr-10 min-[1100px]:flex">
        <h2 className="text-[26px] font-semibold tracking-[-0.015em] text-primary">
          {screen.title}
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-secondary">{screen.why}</p>
        {screen.gestures.length > 0 && (
          <dl className="mt-7 space-y-3.5">
            {screen.gestures.map(([gesture, result]) => (
              <div key={gesture}>
                <dt className="text-[15px] font-medium text-primary">{gesture}</dt>
                <dd className="text-[14px] text-tertiary">{result}</dd>
              </div>
            ))}
          </dl>
        )}
      </aside>
    </div>
  )
}

export function Wall({ view, open }: { view: View; open: (key: string) => void }) {
  return (
    <div className="overflow-y-auto px-8 pb-16 pt-4">
      {groups.map((group) => (
        <section key={group} className="pb-10">
          <h2 className="pb-4 text-[21px] font-semibold text-primary">{group}</h2>
          <div className="flex flex-wrap gap-x-7 gap-y-8">
            {screens
              .filter((screen) => screen.group === group)
              .map((screen) => (
                <div key={screen.key} className="relative w-[250px]">
                  <div className="h-[526px] overflow-hidden" inert>
                    <div
                      className="origin-top-left scale-[0.6] [&_.m-phone]:shadow-none"
                      style={{ width: FRAME.w }}
                    >
                      <Phone
                        key={view.os}
                        start={screen.start}
                        os={view.os}
                        online={!view.offline}
                        scale={0.6}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => open(screen.key)}
                    className="mt-3 block w-full text-center text-[15px] font-medium text-primary after:absolute after:inset-0"
                  >
                    {screen.title}
                  </button>
                </div>
              ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function Rail({ view, open }: { view: View; open: (key: string) => void }) {
  return (
    <nav
      aria-label="Layar prototipe"
      className="hidden min-h-0 w-[210px] shrink-0 overflow-y-auto px-3 pb-6 scrollbar-thin min-[820px]:block"
    >
      {groups.map((group) => (
        <section key={group} className="pt-4">
          <h2 className="px-2.5 pb-1 text-[13px] text-tertiary">{group}</h2>
          {screens
            .filter((screen) => screen.group === group)
            .map((screen) => (
              <button
                key={screen.key}
                type="button"
                aria-current={!view.wall && view.screen === screen.key ? 'page' : undefined}
                onClick={() => open(screen.key)}
                className="block min-h-8 w-full rounded-lg px-2.5 text-left text-[14px] text-secondary hover:bg-state-hover aria-[current=page]:bg-state-selected aria-[current=page]:font-medium aria-[current=page]:text-primary"
              >
                {screen.title}
              </button>
            ))}
        </section>
      ))}
    </nav>
  )
}
