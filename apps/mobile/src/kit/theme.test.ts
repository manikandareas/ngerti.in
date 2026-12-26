import Storage from 'expo-sqlite/kv-store'
import { Uniwind } from 'uniwind'

import { restoreTheme, setTheme } from './theme'

jest.mock('expo-sqlite/kv-store', () => ({ getItemSync: jest.fn(), setItemSync: jest.fn() }))
jest.mock('uniwind', () => ({ Uniwind: { setTheme: jest.fn() } }))

test.each(['light', 'dark', 'system'] as const)('applies and remembers %s', (value) => {
  setTheme(value)
  expect(Storage.setItemSync).toHaveBeenLastCalledWith('appearance.theme', value)
  expect(Uniwind.setTheme).toHaveBeenLastCalledWith(value)
})

test('restores a device override but leaves the default adaptive on invalid data', () => {
  jest.mocked(Storage.getItemSync).mockReturnValueOnce('dark').mockReturnValueOnce('stage')
  jest.mocked(Uniwind.setTheme).mockClear()
  restoreTheme()
  restoreTheme()
  expect(Uniwind.setTheme).toHaveBeenCalledTimes(1)
  expect(Uniwind.setTheme).toHaveBeenCalledWith('dark')
})
