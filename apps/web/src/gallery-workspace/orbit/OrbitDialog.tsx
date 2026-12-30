import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { Destination, PreviewDialog } from '../Destination'
import { primary } from '../redesign/shared'
import { studio, user } from '../sample'

import { apps, shortcutLabels } from './data'

import type { Actions } from '../redesign/shared'

type Props = Actions & {
  id: string
  code: boolean
  close: () => void
  searchItems: { id: string; name: string }[]
  addProject: (name: string) => void
  detail?: { name: string; message: string }
}

const field = 'mb-2 w-full rounded-lg border border-line-control bg-transparent px-3 py-2'
const row =
  'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-3 text-left hover:bg-state-hover'

export function OrbitDialog(props: Props) {
  const { id, code, open, close, searchItems, detail } = props
  const [input, edit] = useState('')

  if (id === 'search') {
    const results = searchItems.filter((item) =>
      item.name.toLowerCase().includes(input.trim().toLowerCase()),
    )
    const title = code ? 'Cari proyek' : 'Cari Bot atau grup'

    return (
      <PreviewDialog title={title} close={close}>
        <input
          type="search"
          className={field}
          placeholder={title}
          aria-label={title}
          value={input}
          onChange={(e) => edit(e.target.value)}
        />
        {results.length ? (
          results.map((item) => (
            <button type="button" key={item.id} className={row} onClick={() => open(item.id)}>
              {item.name}
              <ChevronRight size={15} />
            </button>
          ))
        ) : (
          <p className="py-3 text-secondary">Tidak ada hasil.</p>
        )}
      </PreviewDialog>
    )
  }
  if (id === 'create' && code)
    return (
      <PreviewDialog title="Tambah proyek" close={close}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (input.trim()) props.addProject(input.trim())
          }}
        >
          <input
            className={field}
            required
            aria-label="Nama proyek"
            placeholder="Nama proyek"
            value={input}
            onChange={(event) => edit(event.target.value)}
          />
          <button type="submit" className={primary} disabled={!input.trim()}>
            Tambah proyek
          </button>
        </form>
      </PreviewDialog>
    )

  if (id === 'integrations')
    return (
      <PreviewDialog title="Marketplace" close={close}>
        {apps.map((app) => (
          <div key={app.name} className="flex items-center gap-3 py-2">
            <img
              alt=""
              src={app.logo}
              width="28"
              height="28"
              className="size-7 rounded-lg bg-white p-1"
            />
            {app.name}
          </div>
        ))}
      </PreviewDialog>
    )

  if (id === 'profile')
    return (
      <PreviewDialog title={user.name} close={close}>
        <p className="mb-3 text-secondary">{user.email}</p>
        <button className={row} onClick={() => open('account')}>
          {studio}
          <ChevronRight size={15} />
        </button>
        <button className={row} onClick={() => open('settings')}>
          Pengaturan
          <ChevronRight size={15} />
        </button>
      </PreviewDialog>
    )

  if (detail && (id === 'project' || id === 'conversation'))
    return (
      <PreviewDialog title={detail.name} close={close}>
        {detail.message}
      </PreviewDialog>
    )

  return <Destination {...props} title={shortcutLabels[id]} />
}
