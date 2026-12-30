import { fireEvent, render, screen } from '@testing-library/react-native'
import { act } from 'react'

import { copy } from '../../copy'

import { newTask } from './new-task'
import { Compose, TaskSheet } from './task-sheet'

import type { AgentConversation } from '../../../../web/src/api/agent-types'

const mockAdd = jest.fn()
const mockPush = jest.fn()
const at = '2026-12-25T08:00:00Z'
const mockRows = [
  { sessionId: 'aria', title: 'Aria', avatar: 'cat', lastActiveAt: at },
  { sessionId: 'mochi', title: 'Mochi', avatar: 'dog', lastActiveAt: at, isChiefOfStaff: true },
  {
    sessionId: 'dm',
    kind: 'channel',
    title: '',
    lastActiveAt: at,
    faces: [{ id: 'aria', agent: true }],
  },
] as unknown as AgentConversation[]

jest.mock('../../api/hooks', () => ({
  useSession: () => null,
  useTeamQuery: () => ({}),
  useConversations: () => ({ data: mockRows }),
}))
jest.mock('../../api/config', () => ({
  useServerConfig: () => ({ data: { webUrl: 'https://example.test' } }),
}))
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }))
jest.mock('../chat/outbox', () => ({ outbox: { add: (draft: unknown) => void mockAdd(draft) } }))
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useIsFocused: () => true,
}))

const words = copy().talk

test('a Task goes to the chat of the Bot that was picked, and opens it', async () => {
  await render(<TaskSheet />)
  await act(async () => newTask.write())
  // The Chief of Staff, until another one is picked.
  expect(screen.getByRole('button', { name: words.to('Mochi') })).toBeDisabled()
  await fireEvent.press(screen.getByRole('radio', { name: 'Aria' }))
  await fireEvent.changeText(screen.getByLabelText(words.what('Aria')), ' Cek build ')
  const send = screen.getByRole('button', { name: words.to('Aria') })

  await fireEvent.press(send)
  // The sheet takes a moment to leave.
  await fireEvent.press(send)
  expect(mockAdd).toHaveBeenCalledTimes(1)
  expect(mockAdd).toHaveBeenCalledWith(
    expect.objectContaining({ sessionId: 'dm', text: 'Cek build' }),
  )
  expect(mockPush).toHaveBeenCalledWith('/chat/dm')
})

test('an untouched routine prompt is not a draft and never replaces what was typed', () => {
  newTask.keep('', 'dm')
  newTask.routine('Schedule', 'dm')
  expect(newTask.now()).toMatchObject({ text: 'Schedule', to: 'dm' })
  newTask.close()
  expect(newTask.hasDraft()).toBe(false)
  newTask.keep('Draft', 'other')
  newTask.routine('Schedule', 'dm')
  expect(newTask.now()).toMatchObject({ text: 'Draft', to: 'other', note: 'Schedule' })
  newTask.keep('', 'other')
  newTask.close()
})

test('a message becomes a Task for the Bot it came from', async () => {
  await render(<TaskSheet />)
  await act(async () => newTask.write({ text: 'Cek build', to: 'dm' }))
  expect(screen.getByRole('button', { name: words.to('Aria') })).toBeEnabled()
})

test('closing the sheet keeps what was written, and for whom', async () => {
  await render(<TaskSheet />)
  await act(async () => newTask.write())
  await fireEvent.press(screen.getByRole('radio', { name: 'Aria' }))
  await fireEvent.changeText(screen.getByLabelText(words.what('Aria')), 'Rekap rapat')
  await act(async () => newTask.close())
  await act(async () => newTask.write())
  expect(screen.getByLabelText(words.what('Aria')).props.value).toBe('Rekap rapat')
})

test('a share waits for an explicit recipient and does not replace a task draft', async () => {
  const send = jest.fn()
  const files = [{ uri: 'file:///photo.jpg', fileName: 'photo.jpg', size: 3 }]

  newTask.write({ text: 'keep this task', to: 'aria' })
  newTask.close()
  await render(<Compose share={{ files, send }} />)
  expect(screen.getByText('photo.jpg')).toBeVisible()
  expect(screen.getByRole('button', { name: words.who })).toBeDisabled()
  await fireEvent.press(screen.getByRole('radio', { name: 'Aria' }))
  await fireEvent.press(screen.getByRole('button', { name: words.to('Aria') }))
  expect(send).toHaveBeenCalledWith('aria', mockRows, '')
  newTask.write()
  expect(newTask.now().text).toBe('keep this task')
})

test('the first Bot requires setup, but picking another Bot keeps the shared message', async () => {
  const chief = mockRows[1]

  chief.botOnboarding = 'pending'
  try {
    await render(<Compose text="keep" share={{ files: [], send: jest.fn() }} />)
    await fireEvent.press(screen.getByRole('radio', { name: 'Mochi' }))
    expect(screen.getByRole('button', { name: copy().chat.setupAction })).toBeEnabled()
    expect(screen.queryByRole('button', { name: words.to('Mochi') })).toBeNull()
    await fireEvent.press(screen.getByRole('radio', { name: 'Aria' }))
    expect(screen.getByLabelText(words.what('Aria')).props.value).toBe('keep')
    expect(screen.getByRole('button', { name: words.to('Aria') })).toBeEnabled()
  } finally {
    delete chief.botOnboarding
  }
})
