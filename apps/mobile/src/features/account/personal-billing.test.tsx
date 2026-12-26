import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'

import { copy } from '../../copy'

import { PersonalBilling } from './personal-billing'

const mockOpen = jest.fn()
const mockSend = jest.fn()
const mockSession = { server: { id: 'local', teamId: 'team' }, api: { send: mockSend } }
const mockUpdate = jest.fn()
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (url: string) => mockOpen(url) }))
jest.mock('../../api/hooks', () => ({
  useSession: () => mockSession,
  useTeamQuery: () => ({ data: { canCheckout: true, orders: [] } }),
}))
jest.mock('../../api/queries', () => ({
  queryClient: {
    setQueryData: (...args: unknown[]) => mockUpdate(...args),
    invalidateQueries: jest.fn(),
  },
}))
jest.mock('./query', () => ({
  teamPath: (team: string) => '/teams/' + team,
  keyOf: (key: string) => (server: string, team: string) => [server, key, team],
}))

afterEach(() => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
})

test.each(['opened', 'dismiss'])(
  'only a server check after browser return changes payment state (%s)',
  async (type) => {
    const listen = jest.spyOn(AppState, 'addEventListener')
    const snapshot = { pending: true, orders: [] }
    mockOpen.mockResolvedValueOnce({ type })
    mockSend
      .mockResolvedValueOnce({ url: 'https://sandbox.polar.sh/checkout/test' })
      .mockResolvedValueOnce(snapshot)
    await render(<PersonalBilling />)
    await fireEvent.press(screen.getByText(copy().usage.billing.checkout))
    if (type === 'opened') {
      expect(mockUpdate).not.toHaveBeenCalled()
      await act(async () => {
        for (const [event, listener] of listen.mock.calls)
          if (event === 'change') listener('active')
      })
    }
    expect(mockSend).toHaveBeenLastCalledWith('POST', '/teams/team/cloud/billing/refresh', {})
    expect(mockUpdate).toHaveBeenCalledWith(['local', 'personal-billing', 'team'], snapshot)
  },
)

test('rejects a checkout outside the sandbox', async () => {
  mockSend.mockResolvedValueOnce({ url: 'https://example.org/' })
  await render(<PersonalBilling />)
  await fireEvent.press(screen.getByText(copy().usage.billing.checkout))
  expect(mockOpen).not.toHaveBeenCalled()
  expect(screen.getByText(copy().usage.billing.error)).toBeTruthy()
})
