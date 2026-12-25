import { copy } from '../../copy'
import { snack } from '../../kit/snack'

import { stopRun } from './run-bar'

jest.mock('../../kit/haptics', () => ({ haptics: { success: jest.fn(), warning: jest.fn() } }))

test('says that a reply stopped only after the server says so', async () => {
  const show = jest.spyOn(snack, 'show').mockImplementation(() => undefined)
  let confirm = () => {}
  const stopping = stopRun(() => new Promise((resolve) => (confirm = resolve)))

  expect(show).not.toHaveBeenCalled()
  confirm()
  await stopping
  expect(show).toHaveBeenCalledWith({ text: copy().chat.stopped })

  await stopRun(() => Promise.reject(new Error('still running')))
  expect(show).toHaveBeenLastCalledWith({ text: copy().chat.stopFailed })
})
