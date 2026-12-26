import { act, fireEvent, render, screen } from '@testing-library/react-native'

import { DecisionCard } from '../chat/decision-card'

import { mergeDecisions } from './decisions'
import { Deck } from './deck'

import type { Decision, SignIn } from './decisions'
import type { Failure } from './use-decisions'

const mockPush = jest.fn()
const mockAnswer = jest.fn()
const mockProve = jest.fn<Promise<boolean>, []>()
const mockNow: { list: Decision[]; failed: Record<string, Failure>; online: boolean } = {
  list: [],
  failed: {},
  online: true,
}

jest.mock('expo-localization', () => ({
  getCalendars: () => [{ uses24hourClock: true }],
  getLocales: () => [{ languageTag: 'en-US' }],
}))
jest.mock('expo-sqlite/kv-store', () => ({ getItemSync: () => null, setItemSync: () => undefined }))
jest.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: mockPush }),
}))
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }))
jest.mock('../../api/config', () => ({ useServerConfig: () => ({}) }))
jest.mock('../../api/use-server', () => ({ useServer: () => null }))
jest.mock('../../kit/markdown', () => ({
  Markdown: ({ children }: { children: string }) => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native')

    return <Text>{children}</Text>
  },
}))
jest.mock('../../kit/haptics', () => ({
  haptics: { success: jest.fn(), warning: jest.fn(), select: jest.fn(), threshold: jest.fn() },
}))
jest.mock('../../kit/snack', () => ({ snack: { show: jest.fn() } }))
jest.mock('../../kit/use-now', () => ({
  useOnline: () => mockNow.online,
  useNow: () => Date.now(),
}))
jest.mock('../../system/lock', () => ({ prove: () => mockProve() }))
// A card leaves the screen in an animation, which Jest does not run.
jest.mock('./card', () => ({ Card: ({ children }: { children: unknown }) => children }))
jest.mock('./use-decisions', () => ({
  useDecisions: () => ({
    decisions: mockNow.list,
    failed: mockNow.failed,
    loading: false,
    answer: mockAnswer,
    undo: jest.fn(),
    settle: jest.fn(),
  }),
}))

const soon = new Date(Date.now() + 90_000).toISOString()
const command = (text: string, extra = {}) => ({
  waitId: text,
  kind: 'execute',
  title: 'Bash',
  command: text,
  askedAt: new Date().toISOString(),
  expiresAt: soon,
  ...extra,
})
const question = (extra: object) => ({
  id: 'q',
  status: 'open',
  category: 'preference',
  question: 'Which?',
  askedAt: new Date(0).toISOString(),
  ...extra,
})
const of = ({
  requests = [],
  commands = [],
  signIns = [],
}: {
  requests?: object[]
  commands?: object[]
  signIns?: SignIn[]
}): Decision[] =>
  mergeDecisions(
    {
      conversations: [
        {
          sessionId: 's',
          teamId: 't',
          title: 'Aria',
          avatar: 'a',
          inputRequests: requests,
        } as never,
      ],
      permissions: { s: commands as never },
      signIns,
    },
    Date.now(),
  )
const show = async (list: Decision[]) => {
  mockNow.list = list
  await render(<Deck onClose={jest.fn()} />)
}
const press = (name: string) =>
  act(async () => void fireEvent.press(screen.getByRole('button', { name })))

beforeEach(() => {
  mockAnswer.mockClear()
  mockPush.mockClear()
  mockProve.mockReset()
  mockNow.failed = {}
  mockNow.online = true
})

test('a command is allowed with one press, a destructive one only by holding', async () => {
  await show(of({ commands: [command('npm test')] }))
  await press('Allow once')
  expect(mockAnswer).toHaveBeenCalledWith(mockNow.list[0], { kind: 'approve', account: undefined })

  mockAnswer.mockClear()
  await show(of({ commands: [command('rm -rf build')] }))
  await press('Hold to allow')
  expect(mockAnswer).not.toHaveBeenCalled()
})

test('a notification for a closed decision cannot show the next command instead', async () => {
  mockNow.list = of({ commands: [command('other')] })
  await render(<Deck first="permission:expired" onClose={jest.fn()} />)

  expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull()
  expect(screen.getByText('Already answered or expired.')).toBeTruthy()
  expect(mockAnswer).not.toHaveBeenCalled()
})

test('an Android lock-screen approval still needs the matching card and device owner', async () => {
  mockNow.list = of({ commands: [command('qa')] })
  await render(<Deck first="permission:qa" unlock onClose={jest.fn()} />)
  expect(mockAnswer).not.toHaveBeenCalled()
  mockProve.mockResolvedValueOnce(false)
  await press('Allow once')
  expect(mockAnswer).not.toHaveBeenCalled()
  mockProve.mockResolvedValueOnce(true)
  await press('Allow once')
  expect(mockAnswer).toHaveBeenCalledWith(
    mockNow.list[0],
    expect.objectContaining({ kind: 'approve' }),
  )
})

test('a cut command offers only no and the chat', async () => {
  await show(of({ commands: [command('npm test', { truncated: true })] }))

  expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Open the chat' })).toBeTruthy()
  await press('Deny')
  expect(mockAnswer).toHaveBeenCalledWith(mockNow.list[0], { kind: 'deny' })
})

test('one tap on a choice answers a question', async () => {
  await show(of({ requests: [question({ options: ['Tea', 'Coffee'] })] }))
  await press('Coffee')

  expect(mockAnswer).toHaveBeenCalledWith(mockNow.list[0], { kind: 'reply', choices: ['Coffee'] })
})

test('offline there is nothing to press that answers', async () => {
  mockNow.online = false
  await show(of({ commands: [command('npm test')] }))

  expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Deny' })).toBeNull()
})

test.each<Failure>(['expired', 'elsewhere'])('%s leaves only what clears the card', async (why) => {
  const list = of({ commands: [command('npm test')] })

  mockNow.failed = { [list[0].key]: why }
  await show(list)
  expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Got it' })).toBeTruthy()
})

test('a website sign-in goes out only when its owner proves it', async () => {
  const signIn = {
    id: 'w',
    sessionId: 's',
    bot: 'Aria',
    device: 'Mac',
    origin: 'https://example.com',
    available: true,
    accounts: [{ id: 'one', name: 'Me', maskedUsername: 'm•' }],
    status: 'pending',
    createdAt: soon,
    expiresAt: soon,
  } as never as SignIn

  await show(of({ signIns: [signIn] }))
  mockProve.mockResolvedValue(false)
  await press('Allow')
  expect(mockAnswer).not.toHaveBeenCalled()

  mockProve.mockResolvedValue(true)
  await press('Allow')
  expect(mockAnswer).toHaveBeenCalledTimes(1)
})

test('home previews a draft without answering and opens the matching question', async () => {
  const [decision] = of({
    requests: [
      question({
        body: '# Draft launch',
        options: ['Hari ini, pukul 16.00', 'Besok, pukul 09.00'],
      }),
    ],
  })

  await render(<DecisionCard decision={decision} home />)
  await press('Read draft')
  expect(screen.getByText('# Draft launch')).toBeTruthy()
  await press('Back')
  expect(screen.queryByText('# Draft launch')).toBeNull()
  expect(mockAnswer).not.toHaveBeenCalled()
  expect(mockPush).not.toHaveBeenCalled()
  await press('Pick a time')
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/deck', params: { key: decision.key } })
})
