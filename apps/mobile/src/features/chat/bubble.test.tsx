import { onlineManager } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { copy } from '../../copy'

import { Bubble } from './bubble'
import { HoldSheet } from './hold-sheet'

import type { Post } from './types'

jest.mock('./file-tile', () => ({ FileTile: () => null }))
jest.mock('../../kit/markdown', () => ({ Markdown: () => null }))

const words = copy().chat
const draft = (state?: 'failed'): Post => ({
  id: 'd1',
  role: 'user',
  mine: true,
  at: 1,
  parts: [{ type: 'text', text: 'Halo' }],
  draft: { id: 'd1', streamId: 's', sessionId: 'c', text: 'Halo', files: [], at: 1, state },
})
const show = (post: Post, onHold = jest.fn()) =>
  render(
    <Bubble post={post} quote sessionId="c" group={false} onHold={onHold} onSteps={jest.fn()} />,
    { wrapper: GestureHandlerRootView },
  )

afterEach(() => act(() => onlineManager.setOnline(true)))

test('a message written offline waits for the connection, then is on its way', async () => {
  onlineManager.setOnline(false)
  await show(draft())
  expect(screen.getByText(words.waiting)).toBeTruthy()

  await act(() => onlineManager.setOnline(true))
  expect(screen.getByText(words.sending)).toBeTruthy()
})

test('a tap on a refused message offers to send it again or to delete it', async () => {
  const hold = jest.fn()
  const failed = draft('failed')

  await show(failed, hold)
  await fireEvent.press(screen.getByText('Halo'))
  expect(hold).toHaveBeenCalledWith(failed)

  const [retry, discard] = [jest.fn(), jest.fn()]

  await render(
    <HoldSheet chatId="c" post={failed} onRetry={retry} onDiscard={discard} onClose={jest.fn()} />,
    { wrapper: GestureHandlerRootView },
  )
  expect(screen.getByRole('button', { name: words.retry })).toBeTruthy()
  expect(screen.getByRole('button', { name: words.discard })).toBeTruthy()
  expect(screen.queryByRole('button', { name: words.copy })).toBeNull()
})

test('a refused draft explains when the Bot still needs an account', async () => {
  const post = draft('failed')

  post.draft!.errorCode = 'runtime_required'
  await show(post)
  expect(screen.getByText(words.setupFailed)).toBeTruthy()
})

test('a part that this version does not know says so', async () => {
  const parts = [{ type: 'unknown' }] as Post['parts']

  await show({ id: 'u', role: 'assistant', mine: false, at: 1, parts })
  expect(screen.getByText(words.unknown)).toBeTruthy()
})
