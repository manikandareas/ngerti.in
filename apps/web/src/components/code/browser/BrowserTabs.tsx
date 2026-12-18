import { Globe } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { t } from '../../../i18n'

export function SiteIcon({ host }: { host?: string }) {
  if (!host || /^\d|^localhost[:.]|^\[/.test(host))
    return <Globe aria-hidden className="size-3.5 shrink-0" />

  return (
    <span
      aria-hidden
      className="grid size-4 shrink-0 place-items-center rounded-[4px] bg-action-primary font-serif text-[11px] font-bold uppercase leading-none text-inverse"
    >
      {host[0]}
    </span>
  )
}

export function BrowserTabs({
  tabs,
  active,
  labels,
  locked,
  choose,
}: {
  tabs: number[]
  active: number
  labels: Record<number, string>
  locked: boolean
  choose: (id: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const node = list.current

    if (!node) return
    const reveal = () =>
      node
        .querySelector('[aria-selected=true]')
        ?.scrollIntoView({ inline: 'nearest', block: 'nearest' })

    reveal()
    const observer = new ResizeObserver(reveal)

    observer.observe(node)

    return () => observer.disconnect()
  }, [active, tabs.length])

  return (
    <div
      ref={list}
      role="tablist"
      aria-label={t('Browser tabs')}
      className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain py-1 scrollbar-none"
    >
      {tabs.map((id, i) => {
        const selected = id === active
        const name = labels[id] || t('Tab') + ' ' + String(id)

        return (
          <button
            type="button"
            key={id}
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            disabled={locked && !selected}
            title={name}
            onClick={() => {
              if (!selected) choose(id)
            }}
            onKeyDown={(event) => {
              if (locked) return
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? tabs.length - 1
                    : event.key === 'ArrowLeft'
                      ? (i + tabs.length - 1) % tabs.length
                      : event.key === 'ArrowRight'
                        ? (i + 1) % tabs.length
                        : -1

              if (next < 0) return
              event.preventDefault()
              choose(tabs[next])
              list.current?.querySelectorAll('button')[next]?.focus()
            }}
            className="browser-tab-trigger flex items-center gap-2 px-2.5 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-line-focus disabled:opacity-50"
          >
            <SiteIcon host={labels[id]} />
            <span className="truncate">{name}</span>
          </button>
        )
      })}
    </div>
  )
}
