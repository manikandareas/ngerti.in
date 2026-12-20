import clsx from 'clsx'
import { ChevronRight, X } from 'lucide-react'
import { useRef, useEffect } from 'react'

import { journeys, link } from './journeys'

const groups = [...new Set(journeys.map(({ group }) => group))]
const closeButton =
  'size-8 rounded-lg text-secondary hover:bg-state-hover hover:text-main inline-grid place-items-center'

export function Navigation({
  redesign,
  selected,
  menu,
  close,
}: {
  redesign: boolean
  selected: string
  menu: boolean
  close: () => void
}) {
  const nav = useRef<HTMLElement>(null)

  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, menu])

  return (
    <>
      {menu && (
        <button
          aria-label="Tutup menu"
          className="absolute inset-0 z-10 bg-black/30 md:hidden"
          onClick={() => close()}
        />
      )}
      <nav
        ref={nav}
        aria-label="Alur pemilihan runtime"
        className={clsx(
          'absolute inset-y-0 left-0 z-20 w-64 shrink-0 overflow-y-auto scroll-pt-12 scroll-pb-4 overscroll-contain border-r border-line-control bg-surface-sheet px-3 py-4 md:static md:block',
          !menu && 'hidden',
        )}
      >
        <button
          className={clsx(closeButton, 'absolute right-2 top-2 md:hidden')}
          aria-label="Tutup daftar alur"
          onClick={() => close()}
        >
          <X size={15} />
        </button>
        {groups.map((group) => (
          <div key={group} className="mb-4 last:mb-0">
            <h2 className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[.09em] text-tertiary">
              {group}
            </h2>
            {journeys
              .filter((item) => item.group === group)
              .map(({ id, name, icon: Icon }) => (
                <a
                  key={id}
                  href={link(id, 0, undefined, redesign)}
                  aria-current={selected === id ? 'page' : undefined}
                  onClick={() => close()}
                  className={clsx(
                    'flex h-[34px] items-center gap-2.5 rounded-lg px-3 text-[13px] transition-colors',
                    id === selected
                      ? 'bg-accent-primary/15 font-semibold text-main'
                      : 'text-secondary hover:bg-state-hover hover:text-main',
                  )}
                >
                  <Icon
                    size={16}
                    strokeWidth={1.8}
                    className={clsx(id === selected && 'text-link')}
                  />
                  {name}
                  {id === selected && <ChevronRight size={14} className="ml-auto text-link" />}
                </a>
              ))}
          </div>
        ))}
      </nav>
    </>
  )
}
