import { PanelLeft } from 'lucide-react'
import { useState } from 'react'

import { Destination } from './Destination'
import { section, design, quiet, homeOf } from './options'
import { Orbit } from './orbit/Orbit'
import { Home } from './redesign/Home'
import { Side } from './redesign/Side'

export function Preview() {
  const [collapsed, collapse] = useState(false)
  const [destination, navigate] = useState('')
  const [answer, setAnswer] = useState(quiet ? 'Selesai' : '')

  function open(value: string) {
    const key = value.replace(/^agent-session:|^team\.|^\/teams\/[^/]+\//, '').replace(/^dm-/, '')

    navigate(key === 'home' ? '' : key)

    return true
  }
  const home = section === 'home' ? homeOf(design) : 'a'
  const actions = { open, answer, respond: setAnswer }
  const panel = { ...actions, collapse: () => collapse(true) }

  if (design === 'j' && section !== 'home') return <Orbit />
  if (home === 'actual' || design === 'actual') return null

  return (
    <div className="workspace-desk relative flex h-full min-h-0 overflow-hidden text-primary">
      {section !== 'home' && design !== 'j' && !collapsed && <Side design={design} {...panel} />}
      {collapsed && (
        <button
          aria-label="Buka sidebar"
          className="absolute left-3 top-3 z-50 rounded-lg bg-surface-sheet p-2 hover:bg-state-hover"
          onClick={() => collapse(false)}
        >
          <PanelLeft size={17} />
        </button>
      )}
      {section !== 'sidebar' && (
        <main className="workspace-content-surface flex min-w-0 flex-1 flex-col overflow-hidden">
          <Home design={home} {...actions} />
        </main>
      )}
      {destination && (
        <Destination key={destination} id={destination} {...actions} close={() => navigate('')} />
      )}
    </div>
  )
}
