import { act, fireEvent, render, screen } from '@testing-library/react-native'

import { HOLD_MS, HoldButton } from './hold-button'

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

test('it acts only after the full hold', async () => {
  const done = jest.fn()

  await render(<HoldButton onDone={done}>Hapus</HoldButton>)
  await fireEvent(screen.getByRole('button'), 'pressIn')
  await act(() => jest.advanceTimersByTime(HOLD_MS - 100))
  expect(done).not.toHaveBeenCalled()
  await act(() => jest.advanceTimersByTime(100))
  expect(done).toHaveBeenCalledTimes(1)
})

test('letting go early cancels it', async () => {
  const done = jest.fn()

  await render(<HoldButton onDone={done}>Hapus</HoldButton>)
  await fireEvent(screen.getByRole('button'), 'pressIn')
  await act(() => jest.advanceTimersByTime(500))
  await fireEvent(screen.getByRole('button'), 'pressOut')
  await act(() => jest.advanceTimersByTime(HOLD_MS))
  expect(done).not.toHaveBeenCalled()
})
