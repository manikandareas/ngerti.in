import { Directory, File, Paths } from 'expo-file-system'
import Storage from 'expo-sqlite/kv-store'

import { ApiError } from '../../api/client'
import { servers } from '../../api/servers'

export type Draft = {
  /** The message id. The server takes each one once, so a draft may be sent again. */
  id: string
  streamId: string
  sessionId: string
  text: string
  files: { uri: string; fileName: string; size: number; mediaType?: string }[]
  /** Ids of whom it names with `@`. */
  mentions?: string[]
  /** The message it answers. */
  reply?: { id: string; author: string; text: string }
  /** The uploaded `files`. A message that is sent again must name the same ones. */
  groupId?: string
  at: number
  /** The server refused it. `add` it again to try once more. */
  state?: 'failed'
  errorCode?: string
}
/** `uploaded` keeps the group id of the files for the next try. */
type Send = (draft: Draft, uploaded: (groupId: string) => void) => Promise<void>

/** The server will not take it as it is. A 401 ends the session, it does not judge the message. */
export const refused = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status < 500 && error.status !== 401

const keyOf = (server: string) => `outbox.${server}`
const folderOf = (server: string, ...draft: string[]) =>
  new Directory(Paths.document, 'outbox', server, ...draft)
const clear = (folder: Directory) => {
  if (folder.exists) folder.delete()
}

// Files are stored by name: iOS may move the document folder with an app update.
function read(server: string): Draft[] {
  return JSON.parse(Storage.getItemSync(keyOf(server)) ?? '[]') as Draft[]
}

const listeners = new Set<() => void>()
let version = 0

function write(server: string, drafts: Draft[]): void {
  if (drafts.length) Storage.setItemSync(keyOf(server), JSON.stringify(drafts))
  else Storage.removeItemSync(keyOf(server))
  version++
  for (const listener of listeners) listener()
}

const change = (server: string, id: string, more: Partial<Draft>): void =>
  write(
    server,
    read(server).map((draft) => (draft.id === id ? { ...draft, ...more } : draft)),
  )

const located = (server: string, draft: Draft): Draft => ({
  ...draft,
  files: draft.files.map((file) => ({
    ...file,
    uri: new File(folderOf(server, draft.id), file.uri).uri,
  })),
})

function drop(server: string, id: string): void {
  write(
    server,
    read(server).filter((draft) => draft.id !== id),
  )
  clear(folderOf(server, id))
}

async function sendAll(server: string, send: Send): Promise<void> {
  const stuck = new Set<string>()

  for (;;) {
    // Read again each time: the person may add or remove one meanwhile.
    const draft = read(server).find(({ state, sessionId }) => !state && !stuck.has(sessionId))

    if (!draft) return

    try {
      await send(located(server, draft), (groupId) => change(server, draft.id, { groupId }))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return
      // The chat keeps its order and tries again later. The others do not wait for it.
      if (!refused(error)) {
        stuck.add(draft.sessionId)
        continue
      }
      change(server, draft.id, { state: 'failed', errorCode: error.code })
      continue
    }
    drop(server, draft.id)
  }
}

const flushing = new Map<string, Promise<void>>()

/** Messages the active server does not have yet, oldest first. */
export const outbox = {
  /** Copies the files too, so they outlive the cache they were picked into. */
  add(draft: Draft): void {
    const server = servers.active()?.id

    if (!server) throw new Error('There is no server to write to.')

    const folder = folderOf(server, draft.id)

    if (draft.files.length) folder.create({ intermediates: true, idempotent: true })
    const files = draft.files.map((file, index) => {
      const name = String(index)
      const kept = new File(folder, name)

      if (file.uri !== kept.uri) new File(file.uri).copySync(kept, { overwrite: true })

      return { ...file, uri: name }
    })

    write(server, [
      ...read(server).filter(({ id }) => id !== draft.id),
      { ...draft, files, state: undefined, errorCode: undefined },
    ])
  },

  list(sessionId: string): Draft[] {
    const server = servers.active()?.id

    if (!server) return []

    return read(server)
      .filter((draft) => draft.sessionId === sessionId)
      .map((draft) => located(server, draft))
  },

  /** Whether any chat has a message to send. */
  waiting(): boolean {
    const server = servers.active()?.id

    return server !== undefined && read(server).some(({ state }) => !state)
  },

  /** Changes with every write, to know when to `list` again. */
  version: (): number => version,

  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  },

  /** `send` resolves once the server has the message, and rejects with its `ApiError` if refused. */
  flush(send: Send): Promise<void> {
    const server = servers.active()?.id

    if (!server) return Promise.resolve()

    const running =
      flushing.get(server) ?? sendAll(server, send).finally(() => flushing.delete(server))

    flushing.set(server, running)

    return running
  },

  remove(id: string): void {
    const server = servers.active()?.id

    if (server) drop(server, id)
  },
}

servers.onRemove((server) => {
  write(server, [])
  clear(folderOf(server))
})
