import {
  ExternalLink,
  Columns2,
  House,
  LayoutPanelLeft,
  Moon,
  PanelLeft,
  RotateCcw,
  Sun,
} from 'lucide-react'
import { useLayoutEffect, useState } from 'react'

import { GalleryFrames } from './GalleryFrames'
import { MenuGallery, SidebarSets } from './MenuGallery'
import {
  design,
  option,
  initialSet,
  frameUrl,
  choices,
  original,
  sidebarGroups,
  homeOf,
  section,
  sections,
  ink,
  params,
  quiet,
} from './options'
import { Variants } from './Variants'

import type { Design, Section, SidebarSet } from './options'

const icons = { workspace: LayoutPanelLeft, sidebar: PanelLeft, home: House }
const control =
  'flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 font-medium text-secondary hover:bg-state-hover hover:text-primary aria-pressed:bg-action-primary aria-pressed:text-inverse focus-visible:ring-2 focus-visible:ring-line-focus'

function visibleDesigns(
  view: Section,
  group: SidebarSet,
  choice: Design,
  compare: boolean,
): readonly Design[] {
  if (view === 'sidebar' && group !== 'menu') return sidebarGroups[group]

  return compare ? ['actual', choice] : [choice]
}

export function Gallery() {
  const [view, setView] = useState<Section>(section)
  const [current, choose] = useState<Design>(design)
  const choice = view === 'home' ? homeOf(current) : current
  const [group, setGroup] = useState<SidebarSet>(initialSet)
  const [compare, setCompare] = useState(params.has('compare') && design !== 'actual')
  const [dark, setDark] = useState(ink)
  const [clear, setClear] = useState(quiet)
  const [reset, restart] = useState(0)
  const all = view === 'sidebar'
  const menus = all && group === 'menu'
  const shown = visibleDesigns(view, group, choice, compare)
  const variants = view === 'home' ? original : choices
  const theme = dark ? 'ink' : 'paper'
  const state = clear ? 'clear' : 'active'

  useLayoutEffect(() => {
    const search = new URLSearchParams({ design: choice, view, theme, state })

    if (all) search.set('set', group)
    if (compare) search.set('compare', '1')
    history.replaceState(null, '', `?${search}`)
    document.documentElement.classList.toggle('light', !dark)
  }, [choice, view, theme, state, compare, dark, group, all])

  function select(value: Design) {
    choose(value)
    if (value === 'actual') setCompare(false)
  }

  function expand(value: Design) {
    select(value)
    setCompare(false)
    if (all) setView('workspace')
  }

  return (
    <div className="flex h-full flex-col bg-surface-sunken text-[13px] text-primary">
      <header className="shrink-0 border-b border-line-control bg-surface-sheet px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="flex flex-1 items-center gap-2.5 whitespace-nowrap">
            <img src="/favicon.svg" width="28" height="28" alt="" />
            <h1 className="text-[15px] font-semibold tracking-tight">Galeri ruang kerja</h1>
          </div>
          <Components view={view} setView={setView} />
          <div className="flex flex-1 items-center justify-end gap-1">
            <select
              hidden={menus}
              aria-label="Kondisi kotak masuk"
              className="cursor-pointer rounded-lg border border-line-control bg-surface-sheet py-1.5 pl-2 pr-1 text-secondary"
              value={state}
              onChange={(event) => setClear(event.target.value === 'clear')}
            >
              <option value="active">Perlu jawaban</option>
              <option value="clear">Kotak masuk kosong</option>
            </select>
            <button
              title={dark ? 'Pakai Paper' : 'Pakai Ink'}
              aria-label={dark ? 'Pakai Paper' : 'Pakai Ink'}
              className={control}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Moon size={16} /> : <Sun size={16} />}
              <span className="hidden xl:block">{dark ? 'Ink' : 'Paper'}</span>
            </button>
            <button
              className={control}
              onClick={() => restart((v) => v + 1)}
              title="Ulangi simulasi"
              aria-label="Ulangi simulasi"
            >
              <RotateCcw size={15} />
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-control/60 py-2.5">
          {all ? (
            <SidebarSets control={control} active={group} pick={setGroup} />
          ) : (
            <>
              <Variants
                view={view}
                control={control}
                variants={variants}
                choice={choice}
                select={select}
              />
              <p className="hidden min-w-0 flex-1 text-xs text-tertiary xl:block">
                {option(choice, view).hint}
              </p>
              <div className="ml-auto flex gap-1">
                <a
                  href={frameUrl(choice, view, theme, state)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Buka pratinjau di tab baru"
                  title="Buka pratinjau di tab baru"
                  className={control}
                >
                  <ExternalLink size={15} />
                </a>
                <button
                  className={`${control} border border-line-control`}
                  onClick={() => {
                    if (choice === 'actual') choose(view === 'home' ? 'a' : 'j')
                    setCompare(!compare)
                  }}
                  aria-pressed={compare}
                >
                  <Columns2 size={15} />
                  {compare ? 'Tampil tunggal' : 'Bandingkan'}
                </button>
              </div>
            </>
          )}
        </div>
      </header>
      {menus ? (
        <MenuGallery key={reset} dark={dark} select={expand} />
      ) : (
        <GalleryFrames
          key={reset}
          view={view}
          shown={shown}
          theme={theme}
          state={state}
          expand={expand}
        />
      )}
      <footer className="flex shrink-0 justify-between gap-4 px-6 py-2 text-[11px] text-tertiary">
        <span>Simulasi interaktif · Data contoh</span>
        <span>Pilihan tampilan tersimpan di URL</span>
      </footer>
    </div>
  )
}

function Components({ view, setView }: { view: Section; setView: (section: Section) => void }) {
  return (
    <nav aria-label="Komponen" className="flex gap-1">
      {(Object.keys(sections) as Section[]).map((key) => {
        const Icon = icons[key]

        return (
          <button
            key={key}
            className={control}
            onClick={() => setView(key)}
            aria-pressed={view === key}
          >
            <Icon size={15} />
            {sections[key]}
          </button>
        )
      })}
    </nav>
  )
}
