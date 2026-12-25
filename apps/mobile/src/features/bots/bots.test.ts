import { encodePixelAvatar, parsePixelAvatar } from '../../../../../packages/pixel-avatar/recipe'
import { servers } from '../../api/servers'
import { faceFrom } from '../chat/bots'

import { botMaker, botPage } from './bots'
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
