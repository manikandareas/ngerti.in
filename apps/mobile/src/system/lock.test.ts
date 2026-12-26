import { authenticateAsync, getEnrolledLevelAsync, SecurityLevel } from 'expo-local-authentication'

import { lockOn, prove, setLock } from './lock'

const mockStore = new Map<string, string>()

jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: (key: string) => mockStore.get(key) ?? null,
  setItemSync: (key: string, value: string) => {
    mockStore.set(key, value)
  },
}))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1 },
  AuthenticationType: {},
  authenticateAsync: jest.fn(),
  getEnrolledLevelAsync: jest.fn(),
}))

const ask = jest.mocked(authenticateAsync)
const phone = (level: SecurityLevel, success: boolean) => {
  jest.mocked(getEnrolledLevelAsync).mockResolvedValue(level)
  ask.mockResolvedValue({ success } as never)
}

beforeEach(() => {
  mockStore.clear()
  ask.mockClear()
})

test('a phone without a passcode never keeps its owner out', async () => {
  phone(SecurityLevel.NONE, false)

  expect(await prove()).toBe(true)
  expect(await prove('approval')).toBe(false)
  expect(ask).not.toHaveBeenCalled()
})

test('only the owner turns the lock on, and only the owner turns it off', async () => {
  phone(SecurityLevel.SECRET, false)
  expect(await setLock(true)).toBe(false)

  phone(SecurityLevel.SECRET, true)
  expect(await setLock(true)).toBe(true)

  phone(SecurityLevel.SECRET, false)
  expect(await setLock(false)).toBe(true)
  expect(lockOn()).toBe(true)
})
