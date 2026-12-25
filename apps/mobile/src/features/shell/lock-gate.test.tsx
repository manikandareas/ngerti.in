import { act, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'

import { AWAY_MS } from '../../system/lock'

import { LockGate } from './lock-gate'

import type { AppStateStatus } from 'react-native'

const mockProve = jest.fn<Promise<boolean>, []>()

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-sqlite/kv-store', () => ({ getItemSync: () => null, setItemSync: () => undefined }))
jest.mock('react-native-screens', () => ({
  FullWindowOverlay: ({ children }: { children: unknown }) => children,
}))
jest.mock('../../system/lock', () => ({
  AWAY_MS: 60_000,
  lockOn: () => true,
  prove: () => mockProve(),
  biometric: () => Promise.resolve(null),
  biometricName: () => '',
}))

test('covers at once, and asks again only after a minute away', async () => {
  jest.useFakeTimers()
  const listen = jest.spyOn(AppState, 'addEventListener')

  mockProve.mockResolvedValue(true)
  await render(<LockGate />)
  const go = (state: AppStateStatus) => act(async () => listen.mock.calls.at(-1)?.[1](state))

  expect(mockProve).toHaveBeenCalledTimes(1)
  expect(screen.toJSON()).toBeNull()

  await go('background')
  expect(screen.toJSON()).not.toBeNull()
  jest.advanceTimersByTime(AWAY_MS - 1)
  await go('active')
  expect(screen.toJSON()).toBeNull()
  expect(mockProve).toHaveBeenCalledTimes(1)

  mockProve.mockResolvedValue(false)
  await go('background')
  jest.advanceTimersByTime(AWAY_MS)
  await go('active')
  expect(mockProve).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('header')).toBeTruthy()
})
