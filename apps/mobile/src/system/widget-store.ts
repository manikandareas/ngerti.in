import { File } from 'expo-file-system'
import Storage from 'expo-sqlite/kv-store'
import { widgetsDirectory } from 'expo-widgets'

import { servers } from '../api/servers'
import { copy } from '../copy'

import { snapshot } from './snapshot'
import { publishWidgets } from './widgets'

import type { Snapshot } from './snapshot'
import type { Server } from '../api/servers'
import type { RoomView } from '../features/office/rooms'

const KEY = 'office-widget'
const faces = new Map<number, string>()
const fileAt = (slot: number) =>
  widgetsDirectory ? new File(widgetsDirectory, `desk-${String(slot)}.png`) : undefined

type Saved = { owner: string; at: number; view: Snapshot }

function read(): Saved | null {
  const item = Storage.getItemSync(KEY)

  return item ? (JSON.parse(item) as Saved) : null
}

function save(next: Saved) {
  // Avoid reloading WidgetKit for every React render or elapsed-time tick.
  const value = JSON.stringify(next)

  if (Storage.getItemSync(KEY) === value) return
  publishWidgets(next.view, next.at)
  Storage.setItemSync(KEY, value)
}

export function syncWidgetAccount() {
  const active = servers.active()
  const owner = active && servers.signedIn(active.id) ? active.id : ''

  if (read()?.owner === owner) return
  faces.clear()
  for (let i = 0; i < 3; i++) {
    const file = fileAt(i)

    if (file?.exists) file.delete()
  }
  save({ owner, at: 0, view: snapshot([], 0, undefined, 0, () => undefined) })
}

export function saveSnapshot(
  server: Server,
  rooms: RoomView[],
  waiting: number,
  nextRoutine: number | undefined,
  at: number,
  draw: (recipe: string) => string,
) {
  if (servers.active() !== server || !servers.signedIn(server.id)) return
  const view = snapshot(rooms, waiting, nextRoutine, at, (recipe, slot) => {
    const file = fileAt(slot)

    if (!file) return undefined
    if (faces.get(slot) !== recipe || !file.exists) {
      const png = draw(recipe)

      if (!png.startsWith('data:image/png;base64,')) return undefined
      file.writeSync(png.split(',')[1], { encoding: 'base64' })
      faces.set(slot, recipe)
    }

    return file.uri
  })

  save({ owner: server.id, at, view })
}

/** The server's badge counts unread conversations. Only the Deck knows how many decisions wait. */
export function saveUnread(id: string, badge: number) {
  const current = read()

  if (current?.owner !== id || !current.at || id !== servers.active()?.id || !servers.signedIn(id))
    return
  current.view.unread = badge ? `${copy().push.unread} · ${String(badge)}` : undefined
  save(current)
}
