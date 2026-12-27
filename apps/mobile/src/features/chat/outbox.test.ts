import { ApiError } from '../../api/client'
import { servers } from '../../api/servers'

import { outbox } from './outbox'

import type { Draft } from './outbox'

const mockKv = new Map<string, string>()
const mockFiles = new Set<string>()
let mockServer: { id: string } | null
let mockDocument: string

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('../../api/servers', () => ({
  servers: { active: () => mockServer, signedIn: () => true, onRemove: jest.fn() },
}))
jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: (key: string) => mockKv.get(key) ?? null,
  setItemSync: (key: string, value: string) => {
    mockKv.set(key, value)
  },
  removeItemSync: (key: string) => mockKv.delete(key),
}))
jest.mock('expo-file-system', () => {
  class Entry {
    uri: string

    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/')
    }

    get exists() {
      return [...mockFiles].some((uri) => uri.startsWith(this.uri))
    }

    create = () => undefined

    delete() {
      for (const uri of mockFiles) if (uri.startsWith(this.uri)) mockFiles.delete(uri)
    }

    async copy(target: Entry) {
      if (!mockFiles.has(this.uri)) throw new Error('No such file')
      mockFiles.add(target.uri)
    }
  }

  return {
    Directory: Entry,
    File: Entry,
    Paths: {
      get document() {
        return { uri: mockDocument }
      },
    },
  }
})

const draft = (id: string, more: Partial<Draft> = {}): Draft => ({
  id,
  streamId: `stream-${id}`,
  sessionId: 'chat',
  text: `Pesan ${id}`,
  files: [],
  at: 1,
  ...more,
})
const photo = { uri: 'file:///cache/photo.jpg', fileName: 'photo.jpg', size: 9 }
const removed = jest.mocked(servers.onRemove).mock.calls[0][0]
const ids = () => outbox.list('chat').map(({ id }) => id)

beforeEach(() => {
  mockKv.clear()
  mockFiles.clear()
  mockFiles.add(photo.uri)
  mockServer = { id: 'one' }
  mockDocument = 'file:///container-1'
})

test('a draft keeps its stream id across a restart', async () => {
  await outbox.add(draft('a'))
  jest.isolateModules(() => {
    const restarted = jest.requireActual<{ outbox: typeof outbox }>('./outbox').outbox

    expect(restarted).not.toBe(outbox)
    expect(restarted.list('chat')).toEqual([draft('a')])
  })
})

test('a chat lists its own drafts, on the server they were written for', async () => {
  await outbox.add(draft('a'))
  await outbox.add(draft('b', { sessionId: 'other' }))
  expect(ids()).toEqual(['a'])
  mockServer = { id: 'two' }
  expect(ids()).toEqual([])
  mockServer = null
  expect(ids()).toEqual([])
  await expect(outbox.add(draft('c'))).rejects.toThrow()
})

test('flush sends in order and stops at the first network error', async () => {
  const sent: string[] = []

  for (const id of ['a', 'b', 'c']) await outbox.add(draft(id))
  await outbox.flush(({ id }) => {
    sent.push(id)

    return id === 'b' ? Promise.reject(new TypeError('Network request failed')) : Promise.resolve()
  })
  expect(sent).toEqual(['a', 'b'])
  expect(outbox.list('chat')).toEqual([draft('b'), draft('c')])
})

test('a chat that cannot take messages does not hold up the others', async () => {
  const sent: string[] = []

  await outbox.add(draft('a'))
  await outbox.add(draft('b'))
  await outbox.add(draft('c', { sessionId: 'other' }))
  await outbox.flush(({ id }) => {
    sent.push(id)

    return id === 'a' ? Promise.reject(new ApiError(502, 'code', 'No')) : Promise.resolve()
  })
  expect(sent).toEqual(['a', 'c'])
  expect(ids()).toEqual(['a', 'b'])
  expect(outbox.list('other')).toEqual([])
})

test.each([500, 401])('a %i keeps every draft waiting', async (status) => {
  await outbox.add(draft('a'))
  await outbox.add(draft('b'))
  await outbox.flush(() => Promise.reject(new ApiError(status, 'code', 'No')))
  expect(outbox.list('chat')).toEqual([draft('a'), draft('b')])
})

test('a refused draft is marked and the next one is still sent', async () => {
  const send = jest.fn(({ id }: Draft) =>
    id === 'a' ? Promise.reject(new ApiError(403, 'forbidden', 'No access')) : Promise.resolve(),
  )

  await outbox.add(draft('a'))
  await outbox.add(draft('b'))
  await outbox.flush(send)
  expect(outbox.list('chat')).toEqual([draft('a', { state: 'failed', errorCode: 'forbidden' })])

  // It waits for the person, who sends it again under the same stream id.
  await outbox.flush(send)
  expect(send).toHaveBeenCalledTimes(2)
  await outbox.add(outbox.list('chat')[0])
  expect(outbox.list('chat')).toEqual([draft('a')])
})

test('two flushes at once send once', async () => {
  const send = jest.fn(() => Promise.resolve())

  await outbox.add(draft('a'))
  await outbox.add(draft('b'))
  await Promise.all([outbox.flush(send), outbox.flush(send)])
  expect(send).toHaveBeenCalledTimes(2)
  expect(ids()).toEqual([])
  await outbox.add(draft('c'))
  await outbox.flush(send)
  expect(send).toHaveBeenCalledTimes(3)
})

test('a draft that is removed while it fails does not come back', async () => {
  await outbox.add(draft('a'))
  await outbox.flush(({ id }) => {
    outbox.remove(id)

    return Promise.reject(new ApiError(403, 'forbidden', 'No access'))
  })
  expect(ids()).toEqual([])
})

test('changing server during a flush leaves the other server alone', async () => {
  const sent: string[] = []

  await outbox.add(draft('a'))
  await outbox.add(draft('b'))
  mockServer = { id: 'two' }
  await outbox.add(draft('z'))
  mockServer = { id: 'one' }
  await outbox.flush(({ id }) => {
    sent.push(id)
    mockServer = { id: 'two' }

    return Promise.resolve()
  })
  expect(sent).toEqual(['a', 'b'])
  expect(ids()).toEqual(['z'])
})

test('a file waits in the document folder, wherever iOS moves that', async () => {
  await outbox.add(draft('a', { files: [photo] }))
  // The system may clear the cache, and an app update changes the container path.
  mockFiles.delete(photo.uri)
  mockDocument = 'file:///container-2'

  const uri = 'file:///container-2/outbox/one/a/0'

  expect(outbox.list('chat')[0].files).toEqual([{ ...photo, uri }])
  mockFiles.clear()
  mockFiles.add(uri)
  // Sending again must not copy the file over itself.
  await outbox.add(outbox.list('chat')[0])
  expect(outbox.list('chat')[0].files).toEqual([{ ...photo, uri }])
  expect([...mockFiles]).toEqual([uri])

  await outbox.flush(() => Promise.resolve())
  expect(mockFiles.size).toBe(0)
})

test('a file that cannot be kept leaves no draft behind', async () => {
  mockFiles.clear()
  await expect(outbox.add(draft('a', { files: [photo] }))).rejects.toThrow('No such file')
  expect(ids()).toEqual([])
})

test('an upload stays with its draft, which keeps its place', async () => {
  await outbox.add(draft('a', { files: [photo] }))
  await outbox.add(draft('b'))
  await outbox.flush((_, uploaded) => {
    uploaded('group')

    return Promise.reject(new TypeError('Network request failed'))
  })
  expect(outbox.list('chat').map(({ id, groupId }) => [id, groupId])).toEqual([
    ['a', 'group'],
    ['b', undefined],
  ])
})

test('who shows the drafts hears of every change', async () => {
  const heard = jest.fn()
  const stop = outbox.subscribe(heard)
  const before = outbox.version()

  await outbox.add(draft('a'))
  expect(outbox.version()).not.toBe(before)
  expect(outbox.waiting()).toBe(true)
  await outbox.flush(() => Promise.reject(new ApiError(403, 'forbidden', 'No access')))
  expect(outbox.waiting()).toBe(false)
  outbox.remove('a')
  expect(heard).toHaveBeenCalledTimes(3)
  stop()
  await outbox.add(draft('b'))
  expect(heard).toHaveBeenCalledTimes(3)
})

test('leaving a server drops its drafts and files, and only its own', async () => {
  await outbox.add(draft('a', { files: [photo] }))
  mockServer = { id: 'two' }
  await outbox.add(draft('b', { files: [photo] }))
  removed('one')
  expect(ids()).toEqual(['b'])
  expect([...mockFiles]).toEqual([photo.uri, 'file:///container-1/outbox/two/b/0'])
  mockServer = { id: 'one' }
  expect(ids()).toEqual([])
})

test('switching accounts during a copy neither sends nor leaves a partial upload', async () => {
  const pending = outbox.add(draft('a', { files: [photo] }))

  expect(ids()).toEqual([])
  mockServer = { id: 'two' }
  await expect(pending).rejects.toThrow('account changed')
  expect([...mockFiles]).toEqual([photo.uri])
  expect(mockKv.size).toBe(0)
})

test('a text waits for the previous attachment in its chat only', async () => {
  const first = outbox.add(draft('a', { files: [photo] }))
  const second = outbox.add(draft('b'))
  const other = outbox.add(draft('c', { sessionId: 'other' }))

  expect(ids()).toEqual([])
  expect(outbox.list('other').map(({ id }) => id)).toEqual(['c'])
  await Promise.all([first, second, other])
  expect(ids()).toEqual(['a', 'b'])
})
