import { ApiError, createApi } from './client'
import { download, previewText, upload } from './files'
import { servers } from './servers'

type Reply = { status?: number; body?: unknown }

const mockUploads: [string, string, Record<string, unknown>][] = []
const mockDownloads: [string, string][] = []
const mockWritten = new Map<string, string>()
let mockStored = 200
let mockBroken = false

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: (_: string, text: string) => Promise.resolve(`hash${String(text.length)}`),
}))
jest.mock('expo-sqlite/kv-store', () => ({ getItemSync: () => null, setItemSync: () => undefined }))
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => undefined,
  deleteItemAsync: async () => undefined,
}))
jest.mock('expo-file-system', () => {
  class Entry {
    uri: string
    get size() {
      return mockWritten.get(this.uri)?.length ?? 7
    }
    text = () => Promise.resolve(mockWritten.get(this.uri))

    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/')
    }

    get exists() {
      return (
        mockWritten.has(this.uri) ||
        [...mockWritten.keys()].some((uri) => uri.startsWith(`${this.uri  }/`))
      )
    }

    create = () => undefined
    delete = () => {
      for (const uri of mockWritten.keys())
        if (uri === this.uri || uri.startsWith(`${this.uri  }/`)) mockWritten.delete(uri)
    }
    write = (text: string) => Promise.resolve(mockWritten.set(this.uri, text))

    upload(url: string, options: Record<string, unknown>) {
      mockUploads.push([this.uri, url, options])

      return Promise.resolve({ status: mockStored, body: '', headers: {} })
    }

    static downloadFileAsync(url: string, target: Entry) {
      mockDownloads.push([url, target.uri])
      mockWritten.set(target.uri, 'part')

      return mockBroken ? Promise.reject(new Error('Cut off')) : Promise.resolve(target)
    }
  }

  return { Directory: Entry, File: Entry, Paths: { cache: { uri: 'file:///cache' } } }
})

function server(replies: Record<string, Reply>) {
  const calls: { call: string; body?: unknown }[] = []
  const api = createApi({
    origin: 'https://a',
    token: () => Promise.resolve('nus_1'),
    onSignedOut: () => undefined,
    fetch: (url, init) => {
      const call = `${init?.method ?? 'GET'} ${(url as string).slice('https://a'.length)}`
      const { status = 200, body = {} } = replies[call] ?? { status: 404 }

      calls.push({ call, body: init?.body && JSON.parse(init.body as string) })

      return Promise.resolve(new Response(JSON.stringify(body), { status }))
    },
  })

  return { api, calls }
}
const photo = { uri: 'file:///p.jpg', fileName: 'p.jpg', size: 9, mediaType: 'image/jpeg' }
const CREATE = 'POST /teams/t/file-transfers'
const FINALIZE = 'POST /teams/t/file-transfers/g/finalize'
const created = (uploadUrl = 'https://store/1?sig=x') => ({
  [CREATE]: { status: 201, body: { groupId: 'g', files: [{ id: 'f', uploadUrl }] } },
})
const ready = { [FINALIZE]: { body: { status: 'ready' } } }

beforeEach(() => {
  mockUploads.length = 0
  mockDownloads.length = 0
  mockWritten.clear()
  mockStored = 200
  mockBroken = false
})

test('a file goes to its own address without the session, then the group is finished', async () => {
  const { api, calls } = server({ ...created(), ...ready })

  await expect(upload(api, 't', [photo])).resolves.toBe('g')
  expect(calls).toEqual([
    {
      call: CREATE,
      // The size on disk, which a converted photo does not share with the original.
      body: {
        direction: 'upload',
        files: [{ fileName: 'p.jpg', size: 7, contentType: 'image/jpeg' }],
      },
    },
    { call: FINALIZE },
  ])
  expect(mockUploads).toEqual([
    [
      'file:///p.jpg',
      'https://store/1?sig=x',
      expect.objectContaining({ httpMethod: 'PUT', headers: { 'Content-Type': 'image/jpeg' } }),
    ],
  ])
  expect(JSON.stringify(mockUploads)).not.toContain('nus_1')
})

test('a file the store or the server does not take is an error, not a message without it', async () => {
  mockStored = 403
  await expect(upload(server(created()).api, 't', [photo])).rejects.toMatchObject({
    status: 403,
    code: 'upload_failed',
  })
  mockStored = 200
  const partial = { ...created(), [FINALIZE]: { body: { status: 'partial' } } }

  await expect(upload(server(partial).api, 't', [photo])).rejects.toMatchObject({
    code: 'upload_failed',
  })
  const large = { [CREATE]: { status: 400, body: { error: { code: 'file_too_large' } } } }

  await expect(upload(server(large).api, 't', [photo])).rejects.toMatchObject({
    code: 'file_too_large',
  })
})

test('a file never leaves over an open connection', async () => {
  const { api } = server({ ...created('http://store.example/1'), ...ready })

  await expect(upload(api, 't', [photo])).rejects.toBeInstanceOf(ApiError)
  expect(mockUploads).toEqual([])
})

const files = [
  { id: '1', fileName: 'a.pdf', status: 'ready', downloadUrl: 'https://store/a' },
  { id: '2', fileName: '../b:c.pdf', status: 'ready', downloadUrl: 'https://store/b' },
  { id: '3', fileName: 'lost.pdf', status: 'failed' },
]
const account = { id: 'one', teamId: 't' }
const CHANNEL = 'GET /agent/conversations/c/attachments/g?teamId=t'
const TEAM = 'GET /teams/t/file-transfers/g/download'

test('a file of a channel is found by its name and keeps it', async () => {
  const { api, calls } = server({ [CHANNEL]: { body: { files } } })

  await expect(download(api, account, 'c', { groupId: 'g', fileName: '../b:c.pdf' })).resolves.toBe(
    'file:///cache/downloads/one/g/_b_c.pdf',
  )
  expect(mockDownloads).toEqual([['https://store/b', 'file:///cache/downloads/one/g/_b_c.pdf']])
  expect(calls.map(({ call }) => call)).toEqual([CHANNEL])
})

test('a file of a Task is not under its conversation', async () => {
  const { api, calls } = server({ [TEAM]: { body: { files } } })

  await expect(download(api, account, 'c', { groupId: 'g' })).resolves.toBe(
    'file:///cache/downloads/one/g/a.pdf',
  )
  expect(calls.map(({ call }) => call)).toEqual([CHANNEL, TEAM])
})

test('a file that is gone, or was cut off, leaves nothing to open', async () => {
  const { api } = server({ [TEAM]: { body: { files } } })

  await expect(download(api, account, 'c', { groupId: 'g', fileName: 'lost.pdf' })).rejects.toThrow(
    ApiError,
  )
  await expect(download(api, account, 'c', {})).rejects.toThrow(ApiError)
  mockBroken = true
  await expect(download(api, account, 'c', { groupId: 'g' })).rejects.toThrow('Cut off')
  expect(mockWritten.size).toBe(0)
})

test('sign-out removes only that server’s local copies, including a download still starting', async () => {
  const { api } = server({ [CHANNEL]: { body: { files } } })
  const other = { ...account, id: 'two' }

  await servers.add(
    { ...account, user: { id: 'me', name: 'Me' }, name: 'One', origin: 'https://a' },
    'nus_1',
  )
  const first = await download(api, account, 'c', { groupId: 'g' })
  const second = await download(api, other, 'c', { groupId: 'g' })

  expect(first).not.toBe(second)
  expect(mockWritten.size).toBe(2)
  const pending = download(api, account, 'c', { groupId: 'g' })

  await servers.remove(account.id)
  await expect(pending).rejects.toMatchObject({ code: 'signed_out' })
  expect([...mockWritten.keys()]).toEqual([second])
})

test('a file with its own address needs no server', async () => {
  const { api, calls } = server({})

  await expect(download(api, account, 'c', { url: 'https://x/a.png' })).resolves.toBe(
    'file:///cache/downloads/one/hash15/a.png',
  )
  await expect(
    download(api, account, 'c', { url: 'data:image/png;base64,QUJD', fileName: 'b.png' }),
  ).resolves.toMatch(/b\.png$/)
  expect([...mockWritten.values()]).toEqual(['part', 'QUJD'])
  await expect(download(api, account, 'c', { url: 'file:///private/x' })).rejects.toThrow(ApiError)
  await expect(download(api, account, 'c', { url: 'http://x/a.png' })).rejects.toThrow(ApiError)
  expect(calls).toEqual([])
})

test('only small text documents open inline', async () => {
  const uri = 'file:///cache/notes'

  mockWritten.set(uri, 'Notes')
  await expect(previewText(uri, 'notes.MD')).resolves.toBe('Notes')
  await expect(previewText(uri, 'notes.pdf')).resolves.toBeUndefined()
  mockWritten.set(uri, 'x'.repeat(128 * 1024 + 1))
  await expect(previewText(uri, 'notes.txt')).resolves.toBeUndefined()
})
