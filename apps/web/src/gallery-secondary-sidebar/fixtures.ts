// Gallery-only data and in-memory transport. No requests reach the workspace backend.
import '../workspace-client'
import { workspaceRuntimeStreams } from '../workspace-runtime-streams'

import { unsupported  } from './sampleApi.ts'
import type {FixtureMethods} from './sampleApi.ts';
import { chatMethods } from './chatMethods.ts'
import { runtimeMethods } from './runtimeMethods.ts'
import { skillMethods } from './skillMethods.ts'
import { historyMethods } from './historyMethods.ts'
import { workspaceMethods } from './workspaceMethods.ts'
import { installFixtureFetch } from './fixtureFetch.ts'

const terminalListeners = new Set<(event: { id: string; type: 'data'; data: string }) => void>()

export function installFixtures() {
  // ProjectTerminalDialog talks directly to this object rather than window.api.
  Object.assign(workspaceRuntimeStreams, {
    onLocalTerminalEvent: (
      listener: (event: { id: string; type: 'data'; data: string }) => void,
    ) => {
      terminalListeners.add(listener)

      return () => terminalListeners.delete(listener)
    },
    localTerminalStart: async (id: string) => {
      setTimeout(
        () =>
          terminalListeners.forEach((listener) =>
            listener({
              id,
              type: 'data',
              data: 'Studio Box — gallery terminal\r\nNo commands are executed.\r\n$ ',
            }),
          ),
        100,
      )

      return { id, shell: 'Gallery' }
    },
    localTerminalInput: async (id: string, data: string) => {
      terminalListeners.forEach((listener) =>
        listener({ id, type: 'data', data: data === '\r' ? '\r\n$ ' : data }),
      )
    },
    localTerminalResize: async () => {},
    localTerminalClose: async () => {},
  })
  // The real app API delegates to this interface, and direct request() calls below
  // are handled by the same isolated gallery. Unsupported operations never escape.
  const methods: FixtureMethods = {
    ...chatMethods,
    ...runtimeMethods,
    ...skillMethods,
    ...historyMethods,
    ...workspaceMethods,
  }
  const original = window.api

  window.api = new Proxy(original, {
    get(target, key, receiver) {
      if (typeof key !== 'string') return Reflect.get(target, key, receiver)
      if (Object.hasOwn(methods, key)) return methods[key]
      if (key.startsWith('on')) return () => () => {}

      // Keep all unknown actions local (including native operations).
      return (..._args: unknown[]) => unsupported(key)
    },
  })
  installFixtureFetch()
}

export { TEAM, USER, TEAM_INFO, BOT, DM, GROUP, TASK, BOT_TASK, iso } from './sampleTeam.ts'
export { AGENTS } from './sampleChats.ts'
