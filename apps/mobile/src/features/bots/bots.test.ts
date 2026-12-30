import { encodePixelAvatar, parsePixelAvatar } from '../../../../../packages/pixel-avatar/recipe'
import { servers } from '../../api/servers'
import { faceFrom } from '../chat/bots'

import { botPage } from './bots'
import { botMaker } from './create'
import { shuffle } from './recipe'

const mockFetch = jest.fn<Promise<Response>, [string, RequestInit]>()
let mockIds = 0

jest.mock('expo/fetch', () => ({
  fetch: (url: string, init: RequestInit) => mockFetch(url, init),
}))
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${String(++mockIds)}` }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-network', () => ({
  addNetworkStateListener: () => ({ remove: () => undefined }),
  getNetworkStateAsync: () => Promise.resolve({ isConnected: true }),
}))
jest.mock('expo-sqlite/kv-store', () => ({ getItemSync: () => null, setItemSync: () => undefined }))
jest.mock('expo-secure-store', () => ({
  setItemAsync: () => Promise.resolve(),
  getItemAsync: () => Promise.resolve('nus_1'),
  deleteItemAsync: () => Promise.resolve(),
}))

beforeAll(() =>
  servers.add(
    { id: 's', origin: 'https://a', name: 's', user: { id: 'u', name: 'u' }, teamId: 't' },
    'nus_1',
  ),
)

test('a shuffled face is a recipe that reads back as itself', () => {
  const first = shuffle()
  const face = parsePixelAvatar(first)

  expect(face && encodePixelAvatar(face)).toBe(first)
  expect(parsePixelAvatar(first)).toEqual(face)
  expect(shuffle()).not.toBe(first)
})

test('a double tap creates one Bot, on an agent of the chosen computer', async () => {
  mockFetch.mockImplementation((url) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          url.includes('agent-runtimes')
            ? {
                runtimes: [
                  {
                    id: 'r',
                    label: 'Claude',
                    provider: 'claude-code',
                    status: 'active',
                    local: { deviceId: 'd', signedIn: true },
                  },
                ],
              }
            : { sessionId: url.includes('/channels') ? 'chat' : 'bot' },
        ),
      ),
    ),
  )
  const create = botMaker()
  const input = { name: 'Biji', avatar: 'face', deviceId: 'd' }

  await expect(Promise.all([create(input), create(input)])).resolves.toEqual(['chat', 'chat'])
  const posts = mockFetch.mock.calls.filter(([, init]) => init.method === 'POST')

  expect(posts.map(([url]) => new URL(url).pathname)).toEqual([
    '/agent/bots',
    '/agent/channels',
    '/agent/conversations/chat/agents',
    '/agent/conversations/bot/bot-onboarding',
  ])
  expect(posts[0][0]).toBe('https://a/agent/bots?teamId=t')
  expect(JSON.parse(posts[0][1].body as string)).toMatchObject({
    title: 'Biji',
    avatar: 'face',
    runtimeId: 'r',
  })
})

test('a Bot never starts on an agent the server would refuse to chat with', async () => {
  const agent = (id: string, chat?: object) => ({
    id,
    label: id,
    provider: 'claude-code',
    status: 'active',
    local: { deviceId: 'd', signedIn: true },
    chat,
  })
  const blocked = agent('blocked', { blocked: 'private_computer_required' })
  const answer = (runtimes: object[]) => {
    mockFetch.mockReset()
    mockFetch.mockImplementation((url) =>
      Promise.resolve(
        new Response(
          JSON.stringify(url.includes('agent-runtimes') ? { runtimes } : { sessionId: 'bot' }),
        ),
      ),
    )
  }
  const input = { name: 'Biji', avatar: 'face', deviceId: 'd' }

  const keyed = agent('keyed', {
    privateComputer: true,
    blocked: 'key_required',
    keys: [
      { connectionId: 'personal', label: 'My key', scope: 'personal' },
      { connectionId: 'managed', managed: true },
      { connectionId: 'blocked', blocked: 'denied' },
    ],
  })

  answer([keyed])
  for (const providerConnectionId of ['missing', 'blocked', 'managed', undefined])
    await expect(
      botMaker()({ ...input, runtimeId: 'keyed', providerConnectionId }),
    ).rejects.toMatchObject({ code: 'no_runtime' })
  await botMaker()({ ...input, runtimeId: 'keyed', providerConnectionId: 'personal' })
  expect(
    JSON.parse(
      mockFetch.mock.calls.find(([url]) => url.includes('/agent/bots'))![1].body as string,
    ),
  ).toMatchObject({ providerConnectionId: 'personal', runtimeId: 'keyed' })

  answer([blocked, agent('free', {})])
  await botMaker()(input)
  const made = mockFetch.mock.calls.find(([url]) => url.includes('/agent/bots'))

  expect(JSON.parse(made?.[1].body as string)).toMatchObject({ runtimeId: 'free' })

  answer([agent('first'), agent('selected')])
  await botMaker()({ ...input, runtimeId: 'selected' })
  const selected = mockFetch.mock.calls.find(([url]) => url.includes('/agent/bots'))

  expect(JSON.parse(selected?.[1].body as string)).toMatchObject({ runtimeId: 'selected' })

  answer([agent('first')])
  await expect(botMaker()({ ...input, runtimeId: 'selected' })).rejects.toMatchObject({
    code: 'no_runtime',
  })
  expect(mockFetch.mock.calls.some(([, init]) => init.method === 'POST')).toBe(false)

  answer([blocked, { ...agent('signed-out'), local: { deviceId: 'd', signedIn: false } }])
  await expect(botMaker()(input)).rejects.toMatchObject({ code: 'no_runtime' })
  expect(mockFetch.mock.calls.some(([, init]) => init.method === 'POST')).toBe(false)
})

test('an uncertain retry repeats the same Bot request, but editing starts a new one', async () => {
  mockFetch.mockReset()
  let lookups = 0

  mockFetch.mockImplementation((url) => {
    if (url.includes('agent-runtimes')) {
      const runtime = {
        id: String(++lookups),
        label: 'Agent',
        provider: 'codex',
        status: 'active',
        local: { deviceId: 'd', signedIn: true },
      }

      return Promise.resolve(new Response(JSON.stringify({ runtimes: [runtime] })))
    }

    return Promise.reject(new Error('Lost reply'))
  })
  const create = botMaker()
  const input = { name: 'Biji', avatar: 'face', deviceId: 'd' }

  await expect(create(input)).rejects.toThrow('Lost reply')
  await expect(create({ ...input })).rejects.toThrow('Lost reply')
  await expect(create({ ...input, name: 'Kopi' })).rejects.toThrow('Lost reply')

  const posts = mockFetch.mock.calls.filter(([, init]) => init.method === 'POST')
  const keys = posts.map(([, init]) => new Headers(init.headers).get('Idempotency-Key'))

  expect(lookups).toBe(2)
  expect(posts[1][1].body).toBe(posts[0][1].body)
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
  expect(keys[2]).not.toBe(keys[0])
  expect(JSON.parse(posts[2][1].body as string)).toMatchObject({ title: 'Kopi', runtimeId: '2' })
})

test('a form cannot create its Bot on a different workspace after a switch', async () => {
  const create = botMaker()
  const current = servers.active()!

  mockFetch.mockReset()
  await servers.add({ ...current, teamId: 'another' }, 'nus_1')
  await expect(create({ name: 'Tea', avatar: 'face', deviceId: 'd' })).rejects.toMatchObject({
    code: 'offline',
  })
  expect(mockFetch).not.toHaveBeenCalled()
  await servers.add(current, 'nus_1')
})

test('the screen shows for the owner of a Bot whose computer can show a desktop', () => {
  const row = {
    sessionId: 'b',
    title: 'B',
    avatar: 'a',
    runtimeId: 'local_u_d',
    firstMessage: '',
    messageCount: 0,
    createdAt: '',
    lastActiveAt: '',
  }
  const device = { deviceId: 'd', label: 'Box', platform: 'linux', online: true }
  const page = (isOwner: boolean, desktopRuntimeId?: string) =>
    botPage('b', {
      conversations: [{ ...row, isOwner }],
      devices: [{ ...device, desktopRuntimeId }],
      runtimes: [],
      routines: [],
      goals: [],
      asking: new Set(),
    })

  expect(page(true, 'local_u_d')?.screen).toEqual({ sessionId: 'b' })
  expect(page(true)?.screen).toBeUndefined()
  expect(page(false, 'local_u_d')?.screen).toBeUndefined()
})

test('an uploaded photo is shown as a photo, over the face its id draws', () => {
  const photo = 'https://a/avatars/1/2.webp'

  expect(faceFrom('bot', photo, 'sky')).toEqual({ avatar: 'bot', photo })
  expect(faceFrom('bot', '07-ada', 'sky')).toEqual({ avatar: '07-ada', background: 'sky' })
  expect(faceFrom('bot')).toEqual({ avatar: 'bot' })
})
