import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'

import { ArrowLeft, ArrowRight, Minimize2 } from '../components/code/icons'

import { groups, screens } from './scenarios'
import { Tool, Toolbar, Brand } from './Toolbar'

import type { Demo, Options, Screen } from './scenarios'
import type { ReactNode } from 'react'

type Props = {
  demo: Demo
  jump: (screen: Screen) => void
  configure: (patch: Partial<Options>) => void
  children: ReactNode
}

const narrow = window.matchMedia('(max-width: 899px)')
const number = (i: number) => String(i).padStart(2, '0')

function Rail({ demo, jump }: Pick<Props, 'demo' | 'jump'>) {
  const { screen, t } = demo
  const rail = useRef<HTMLElement>(null)

  useEffect(() => {
    rail.current?.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest' })
  }, [screen])

  return (
    <aside className="cloud-rail flex min-h-0 flex-col bg-surface-canvas">
      <div className="px-4 py-3 min-[900px]:hidden">
        <Brand />
      </div>
      <nav
        ref={rail}
        aria-label={t('Layar prototipe', 'Prototype screens')}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-3 pt-2 scrollbar-thin"
      >
        {groups.map(([id, en], group) => (
          <section key={id}>
            <h2 className="mb-1.5 px-2 text-xs font-medium text-tertiary">{t(id, en)}</h2>
            {screens.map(
              ([key, category, title, english, Icon], i) =>
                category === group && (
                  <button
                    type="button"
                    key={key}
                    data-screen={key}
                    aria-current={screen === key ? 'page' : undefined}
                    onClick={() => jump(key)}
                    className={clsx(
                      'flex min-h-[34px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left text-[13px]',
                      screen === key
                        ? 'bg-accent-primary/15 font-medium text-link'
                        : 'text-secondary hover:bg-state-hover hover:text-main',
                    )}
                  >
                    <Icon />
                    <span className="grow">{t(title, english)}</span>
                    <span
                      className={clsx(
                        'font-mono text-[10.5px] tabular-nums',
                        screen !== key && 'text-tertiary',
                      )}
                    >
                      {number(i + 1)}
                    </span>
                  </button>
                ),
            )}
          </section>
        ))}
      </nav>
      <div className="flex items-center gap-2 border-t border-line-control/70 px-5 py-3.5 text-xs text-secondary">
        <span className="size-1.5 rounded-full bg-accent-primary" />
        {t('Prototipe · Data contoh', 'Prototype · Sample data')}
      </div>
    </aside>
  )
}

function Variants({ demo }: { demo: Demo }) {
  const { t, variant, variantChange } = demo
  const labels = {
    A: t('Ringkasan', 'Overview'),
    B: t('Per kuota', 'By resource'),
    C: t('Aktivitas', 'Activity'),
  }

  function next(by: number) {
    const keys = ['A', 'B', 'C'] as const

    variantChange(keys[(keys.indexOf(variant) + by + keys.length) % keys.length])
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.defaultPrevented
      )
        return
      if (
        (event.target as HTMLElement).closest(
          'input,select,textarea,[contenteditable],[role="dialog"],[role="radiogroup"]',
        )
      )
        return
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        next(event.key === 'ArrowRight' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', key)

    return () => window.removeEventListener('keydown', key)
  })

  return (
    <div className="absolute inset-x-0 bottom-3 z-10 mx-auto flex w-fit max-w-full items-center gap-1 rounded-full bg-action-primary p-1 text-[13px] text-inverse shadow-lg">
      <button
        type="button"
        className="grid size-8 place-items-center rounded-full hover:opacity-70"
        aria-label={t('Variasi sebelumnya', 'Previous variant')}
        onClick={() => next(-1)}
      >
        <ArrowLeft />
      </button>
      <span className="min-w-32 text-center font-medium" aria-live="polite">
        {variant} · {labels[variant]}
      </span>
      <button
        type="button"
        className="grid size-8 place-items-center rounded-full hover:opacity-70"
        aria-label={t('Variasi berikutnya', 'Next variant')}
        onClick={() => next(1)}
      >
        <ArrowRight />
      </button>
    </div>
  )
}

export function Gallery({ demo, jump, configure, children }: Props) {
  const [small, setSmall] = useState(narrow.matches)
  const [collapsed, setCollapsed] = useState(narrow.matches)
  const [focus, setFocus] = useState(false)
  const { screen, t, width } = demo
  const compare = !focus && ['usage', 'low', 'pending'].includes(screen)

  useEffect(() => {
    const onResize = () => {
      setSmall(narrow.matches)
      setCollapsed(narrow.matches)
    }

    narrow.addEventListener('change', onResize)

    return () => narrow.removeEventListener('change', onResize)
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || document.querySelector('[role="dialog"]')) return
      if (small) setCollapsed(true)
      setFocus(false)
    }
    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [small])

  function select(target: Screen) {
    if (small) setCollapsed(true)
    jump(target)
  }

  return (
    <div
      className="cloud-gallery overflow-hidden bg-surface-canvas text-main"
      data-focus={focus}
      data-collapsed={collapsed}
    >
      {!focus && (
        <>
          {!collapsed && (
            <div className="cloud-brand flex items-center pl-5">
              <Brand />
            </div>
          )}
          <Toolbar
            demo={demo}
            configure={configure}
            select={select}
            collapse={() => setCollapsed(!collapsed)}
            expand={() => setFocus(true)}
          />
          {!collapsed && (
            <>
              {small && (
                <button
                  className="fixed inset-x-0 bottom-0 top-[50px] z-40 bg-black/30"
                  aria-label={t('Tutup daftar', 'Close list')}
                  onClick={() => setCollapsed(true)}
                />
              )}
              <Rail demo={demo} jump={select} />
            </>
          )}
        </>
      )}
      <main
        className={clsx(
          'cloud-stage relative h-full min-w-0',
          !focus && 'sm:pb-3 sm:pr-3',
          collapsed && !focus && 'sm:pl-3',
        )}
        data-phone={Boolean(width)}
      >
        <div
          style={{ maxWidth: width || undefined }}
          className={clsx(
            '@container relative isolate mx-auto h-full min-w-0 overflow-hidden bg-surface-sheet',
            compare && 'pb-14',
            (!focus || width) && 'ring-1 ring-line-control sm:rounded-[16px] sm:shadow-sm',
          )}
        >
          {children}
          {compare && <Variants demo={demo} />}
        </div>
        {focus && (
          <div className="absolute bottom-2 right-2 z-20 rounded-lg border border-line-control bg-surface-raised shadow-sm">
            <Tool
              label={t('Keluar layar penuh', 'Exit full screen')}
              onClick={() => setFocus(false)}
            >
              <Minimize2 />
            </Tool>
          </div>
        )}
      </main>
    </div>
  )
}
