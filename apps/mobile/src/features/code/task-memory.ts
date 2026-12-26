import type { Server } from '../../api/servers'

/** A task ID can exist on different servers. A fresh sign-in gets a new server object. */
export function taskMemory<T>() {
  const entries = new WeakMap<Server, Map<string, T>>()

  return {
    get(server: Server | undefined, id: string) {
      return server && entries.get(server)?.get(id)
    },
    set(server: Server, id: string, value: T) {
      const tasks = entries.get(server) ?? new Map<string, T>()

      tasks.set(id, value)
      entries.set(server, tasks)
    },
    delete(server: Server, id: string) {
      entries.get(server)?.delete(id)
    },
  }
}
