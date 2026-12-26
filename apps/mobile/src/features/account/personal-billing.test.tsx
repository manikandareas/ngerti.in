import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'

import { copy } from '../../copy'

import { PersonalBilling } from './personal-billing'

let mockOrders: object[] = []
let mockPending = false
let mockSandbox = true
const mockInvalidate = jest.fn()
const mockOpen = jest.fn()
const mockSend = jest.fn()
const mockSession = { server: { id: 'local', teamId: 'team' }, api: { send: mockSend } }
const mockUpdate = jest.fn()

jest.mock('expo-web-browser', () => ({
  WebBrowserResultType: { OPENED: 'opened' },
  openBrowserAsync: (url: string) => mockOpen(url),
}))
jest.mock('../../api/hooks', () => ({
  useSession: () => mockSession,
  useTeamQuery: () => ({
    data: { sandbox: mockSandbox, pending: mockPending, canCheckout: true, orders: mockOrders },
  }),
}))
jest.mock('../../api/queries', () => ({
  queryClient: {
    setQueryData: (...args: unknown[]) => mockUpdate(...args),
    invalidateQueries: (...args: unknown[]) => mockInvalidate(...args),
  },
}))
jest.mock('./query', () => ({
  teamPath: (team: string) => `/teams/${team}`,
  keyOf: (key: string) => (server: string, team: string) => [server, key, team],
}))

afterEach(() => {
  mockOrders = []
  mockPending = false
  mockSandbox = true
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

test('production labels and destinations stay separate from sandbox', async () => {
  mockSandbox = false
  mockSend.mockResolvedValueOnce({ url: 'https://sandbox.polar.sh/checkout/test' })
  await render(<PersonalBilling />)
  await fireEvent.press(screen.getByText(copy().usage.billing.subscribe))
  expect(mockOpen).not.toHaveBeenCalled()
  expect(screen.getByText(copy().usage.billing.error)).toBeTruthy()
  mockOpen.mockResolvedValueOnce({ type: 'dismiss' })
  mockSend
    .mockResolvedValueOnce({ url: 'https://polar.sh/checkout/test' })
    .mockResolvedValueOnce({ orders: [] })
  await fireEvent.press(screen.getByText(copy().usage.billing.subscribe))
  expect(mockOpen).toHaveBeenCalledWith('https://polar.sh/checkout/test')
})

test('a delayed payment refreshes the visible quota when polling confirms it', async () => {
  mockPending = true
  const view = await render(<PersonalBilling />)

  expect(screen.getByText(copy().usage.billing.unfinished)).toBeTruthy()
  expect(mockInvalidate).not.toHaveBeenCalled()
  mockPending = false
  await view.rerender(<PersonalBilling />)
  expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ['local', 'cloud', 'team'] })
})

test('payment history shows the tax-inclusive receipt and refund on demand', async () => {
  mockOrders = [
    {
      id: 'order',
      date: '2026-12-26T00:00:00Z',
      receipt: 'RCPT-TEST',
      total: 14900000,
      tax: 1476577,
      refunded: 14900000,
      status: 'refunded',
    },
  ]
  await render(<PersonalBilling />)
  expect(screen.queryByText(/RCPT-TEST/)).toBeNull()
  await fireEvent.press(screen.getByText(copy().usage.billing.history))
  expect(screen.getByText(/RCPT-TEST.*14\.765,77.*149\.000/)).toBeTruthy()
  await fireEvent.press(screen.getByText(copy().usage.billing.hideHistory))
  expect(screen.queryByText(/RCPT-TEST/)).toBeNull()
})
