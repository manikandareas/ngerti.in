import { fireEvent, render, screen } from '@testing-library/react-native'

import { CommandBar } from './command-bar'

const line = "git diff --check && grep -q 'Halo QA' hello.ts && echo QA_PASS"

test('the line survives a failed attach and is sent unchanged only after Run', async () => {
  const send = jest.fn()
  const bar = (enabled: boolean, hidden: boolean) => (
    <CommandBar
      id="qa"
      ctrl={false}
      setCtrl={jest.fn()}
      raw={false}
      send={send}
      hidden={hidden}
      enabled={enabled}
    />
  )
  const view = await render(bar(true, false))

  await fireEvent.changeText(screen.getByLabelText('Command'), line)
  await view.rerender(bar(false, true))
  expect(screen.queryByLabelText('Command')).toBeNull()
  await view.rerender(bar(false, false))
  const input = screen.getByDisplayValue(line)

  await fireEvent(input, 'submitEditing', { nativeEvent: { text: line } })
  expect(send).not.toHaveBeenCalled()
  await view.rerender(bar(true, false))
  expect(screen.getByDisplayValue(line)).toBeTruthy()
  await fireEvent.press(screen.getByText('Run'))
  expect(send.mock.calls).toEqual([[line + '\r']])
  expect(screen.getByDisplayValue('')).toBeTruthy()
})
