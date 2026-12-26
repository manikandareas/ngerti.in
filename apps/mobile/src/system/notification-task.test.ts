import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'

import { handleTask } from './notification-task'
import { updateTurn } from './turn-notification'
import { saveUnread } from './widget-store'

const mockServer = { id: 'local', origin: 'https://my.example', teamId: 'team', user: { id: 'me' } }
const mockScope = { server: 'https://my.example', accountId: 'me', teamId: 'team' }
const mockEnabled = jest.fn(() => true)

jest.mock('expo-notifications', () => ({
  scheduleNotificationAsync: jest.fn(),
  setBadgeCountAsync: jest.fn(),
}))
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }))
jest.mock('../api/servers', () => ({
  servers: { active: () => mockServer, list: () => [mockServer], signedIn: () => mockEnabled() },
}))
jest.mock('./push-store', () => ({ preference: () => ({ enabled: true }) }))
jest.mock('./push', () => ({ allowed: () => [mockScope] }))
jest.mock('./turn-notification', () => ({ updateTurn: jest.fn() }))
jest.mock('./widget-store', () => ({ saveUnread: jest.fn() }))

const os = Platform.OS
const respond = (action: string) =>
  handleTask({
    actionIdentifier: action,
    notification: {
      date: 1,
      request: {
        trigger: null,
        identifier: 'original',
        content: {
          title: null,
          body: null,
          subtitle: null,
          sound: null,
          image: null,
          categoryIdentifier: null,
          threadIdentifier: null,
          data: {
            ...mockScope,
            sessionId: 'dm',
            decision: { id: 'wait', kind: 'permission', answerToken: 'single-use' },
          },
        },
      },
    },
  })

beforeEach(() => {
  Platform.OS = 'android'
  jest.clearAllMocks()
})
afterEach(() => {
  Platform.OS = os
  jest.restoreAllMocks()
})

test('a receipt replaces the alert and retains only the destination', async () => {
  const send = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(null, { status: 410 }))
    .mockRejectedValueOnce(new Error('offline'))

  await respond('deny')
  await respond('deny')
  expect(send).toHaveBeenCalledTimes(2)
  expect(Notifications.scheduleNotificationAsync).toHaveBeenNthCalledWith(1, {
    identifier: 'original',
    trigger: { channelId: 'running' },
    content: {
      title: 'Ngertiin',
      body: 'Already answered or expired.',
      data: { ...mockScope, sessionId: 'dm' },
    },
  })
  expect(Notifications.scheduleNotificationAsync).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      content: expect.objectContaining({ body: expect.stringContaining('Open Ngertiin') }),
    }),
  )
})

test('only the native delegate owns iOS actions and Android opens approvals', async () => {
  const send = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network expected'))

  await respond('approve')
  mockEnabled.mockReturnValueOnce(false)
  await respond('deny')
  Platform.OS = 'ios'
  await respond('deny')
  expect(send).not.toHaveBeenCalled()
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled()
})

test('a badge belongs to one account and an ongoing card is never an alert', async () => {
  const item = { kind: 'badge', badge: '4', accountId: 'me', server: mockServer.origin }

  for (const data of [
    item,
    { ...item, server: 'https://elsewhere.example' },
    { ...item, accountId: 'elsewhere' },
    { ...item, badge: '-3' },
  ])
    await handleTask({ data, notification: null })
  await handleTask({
    data: { dataString: JSON.stringify({ kind: 'activity', card: 'test-card' }) },
    notification: null,
  })
  expect(Notifications.setBadgeCountAsync).toHaveBeenCalledTimes(1)
  expect(saveUnread).toHaveBeenCalledWith(mockServer.id, 4)
  expect(updateTurn).toHaveBeenCalledWith('test-card')
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled()
})
