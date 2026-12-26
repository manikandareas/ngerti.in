import { act, render } from '@testing-library/react-native'
import { Platform, Text } from 'react-native'

import { BottomSheet } from './sheet'

const os = Platform.OS

beforeEach(() => jest.useFakeTimers())
afterEach(() => {
  Platform.OS = os
  jest.useRealTimers()
})

test('Android launches a waiting picker once after the sheet closes', async () => {
  Platform.OS = 'android'
  const picked = jest.fn()
  const sheet = (open: boolean) => (
    <BottomSheet open={open} title="Add" onClose={jest.fn()} onGone={() => picked()}>
      <Text>Files</Text>
    </BottomSheet>
  )
  const view = await render(sheet(false))

  expect(picked).not.toHaveBeenCalled()
  await view.rerender(sheet(true))
  await act(() => jest.advanceTimersByTime(500))
  expect(picked).not.toHaveBeenCalled()
  await view.rerender(sheet(false))
  await act(() => jest.advanceTimersByTime(500))
  await view.rerender(sheet(false))
  expect(picked).toHaveBeenCalledTimes(1)
})
