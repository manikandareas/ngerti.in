import { fireEvent, render, screen } from '@testing-library/react-native'
import { Archive } from 'lucide-react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { Row } from './rows'
import { SwipeRow } from './swipe-row'

test('a screen reader can run what the swipe does', async () => {
  const archive = jest.fn()
  const open = jest.fn()

  await render(
    <SwipeRow action="Arsipkan" icon={Archive} onAction={archive}>
      <Row title="Mochi" onPress={open} />
    </SwipeRow>,
    { wrapper: GestureHandlerRootView },
  )
  const row = screen.getByRole('button', { name: 'Mochi' })

  expect(row.props.accessibilityActions).toEqual([{ name: 'Arsipkan', label: 'Arsipkan' }])
  await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'Arsipkan' } })
  expect(archive).toHaveBeenCalledTimes(1)
  expect(open).not.toHaveBeenCalled()
})
