// The last searches of each server, kept on the phone.
import Storage from 'expo-sqlite/kv-store'
import { useSyncExternalStore } from 'react'

import { servers } from '../../api/servers'
import { useServer } from '../../api/use-server'

const KEPT = 8
const listeners = new Set<() => void>()
const read = new Map<string, readonly string[]>()
const NONE: readonly string[] = []
const keyOf = (server: string) => `recent-searches.${server}`

export function recent(server: string): readonly string[] {
  let list = read.get(server)

  if (!list) {
    list = JSON.parse(Storage.getItemSync(keyOf(server)) ?? '[]') as string[]
    read.set(server, list)
  }

  return list
}

function write(server: string, list: readonly string[]): void {
  read.set(server, list)
  if (list.length) Storage.setItemSync(keyOf(server), JSON.stringify(list))
  else Storage.removeItemSync(keyOf(server))
  for (const listener of listeners) listener()
}

/** Newest first, once each. */
export function remember(server: string, text: string): void {
  const word = text.trim()

  if (!word) return
  const rest = recent(server).filter((other) => other.toLowerCase() !== word.toLowerCase())

  write(server, [word, ...rest].slice(0, KEPT))
}

servers.onRemove((id) => write(id, NONE))

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function useRecent() {
  const id = useServer()?.server.id
  const list = useSyncExternalStore(subscribe, () => (id ? recent(id) : NONE))

  return {
    list,
    remember: (text: string): void => {
      if (id) remember(id, text)
    },
    clear: (): void => {
      if (id) write(id, NONE)
    },
  }
}
