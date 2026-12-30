import { Maximize2 } from 'lucide-react'
import { useState } from 'react'

import { Destination } from './Destination'
import { designs, gardens, groups, minimal, sets, sidebarWidth } from './options'
import { SidebarFooter } from './redesign/SidebarFooter'

import type { SidebarDesign, SidebarSet } from './options'

export function SidebarSets({
  active,
  pick,
  control,
}: {
  active: SidebarSet
  pick: (value: SidebarSet) => void
  control: string
}) {
  return (
    <>
      <nav className="flex gap-1" aria-label="Seri sidebar">
        {sets.map((key) => (
          <button
            key={key}
            className={control}
            aria-pressed={active === key}
            onClick={() => pick(key)}
          >
            {groups[key]}
          </button>
        ))}
      </nav>
      <p className="flex-1 text-xs text-secondary">
        {active === 'menu'
          ? 'Coba menu A–I di sini. Untuk rancangan terbaru, pilih J · Orbit.'
          : 'Pilih judul untuk mencoba sidebar di ruang kerja.'}
      </p>
    </>
  )
}

export function MenuGallery({
  dark,
  select,
}: {
  dark: boolean
  select: (value: SidebarDesign) => void
}) {
  const [destination, navigate] = useState('')
  const [answer, respond] = useState('')

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto grid min-h-full max-w-[1000px] grid-cols-[repeat(auto-fit,282px)] content-center justify-center gap-x-6 gap-y-4 px-3 py-3 lg:gap-x-10 [@media(min-height:900px)]:gap-y-7">
        {[...minimal, ...gardens].map((key) => (
          <section key={key} aria-label={designs[key].name}>
            <button
              type="button"
              className="mb-1.5 flex w-full items-center gap-2 rounded-md px-1 py-0.5 font-medium hover:text-link"
              onClick={() => select(key)}
              title="Lihat ukuran penuh"
            >
              <span className="font-mono text-xs text-tertiary">{key.toUpperCase()}</span>
              {designs[key].name}
              <Maximize2 size={13} className="ml-auto text-tertiary" aria-hidden />
            </button>
            <div
              style={{ width: sidebarWidth(key) + 2 }}
              className="flex h-[174px] flex-col justify-end rounded-2xl border border-line-control bg-surface-canvas p-3 shadow-sm"
            >
              <SidebarFooter design={key} dark={dark} open={navigate} />
            </div>
          </section>
        ))}
      </div>
      {destination && (
        <Destination
          key={destination}
          id={destination}
          open={navigate}
          close={() => navigate('')}
          answer={answer}
          respond={respond}
        />
      )}
    </div>
  )
}
