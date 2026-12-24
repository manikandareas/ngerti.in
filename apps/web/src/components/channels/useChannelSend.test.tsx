import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ComposerSend } from '../agent/panel/composerMentionChips'

const dom = new Window({ url: 'http://localhost/' })

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

type Post = { text: string; id: string; land: () => void; fail: (error: Error) => void }
const posts: Post[] = []

mock.module('../../api', () => ({
  api: {
    agentPostChannelMessage: (_channel: string, _team: string, text: string, id: string) =>
      new Promise<void>((land, fail) => {
        posts.push({ text, id, land, fail })
      }),
  },
}))
mock.module('../agent/panel/attachments', () => ({ makeAttachmentTurn: mock() }))
mock.module('../ui/toast', () => ({ toast: { apiError: mock() } }))

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { useChannelSend } = await import('./useChannelSend')

test('an earlier post landing keeps the id a later, failed one retries with', async () => {
  const restore = mock()
  const refresh = mock()
  let current: ComposerSend | undefined
  const send = (text: string) => current?.(text, [])

  function Harness() {
    current = useChannelSend({
      teamId: 'team',
      channelId: 'chat',
      user: { id: 'me', name: 'Me', username: 'me', email: 'test@example.invalid', avatarURL: '' },
      replying: null,
      setReplying: mock(),
      setSending: mock(),
      setRestore: restore,
      stickToBottom: mock(),
      refresh,
    })

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <Harness />
      </QueryClientProvider>,
    ),
  )
  expect(send('  ')).toBe(true)
  expect(posts).toHaveLength(0)
  send('one')
  send('two')
  const [one, two] = posts

  await act(() => one?.land())
  expect(refresh).toHaveBeenCalledTimes(1)
  await act(() => two?.fail(new Error('offline')))
  expect(restore).toHaveBeenCalledWith(expect.objectContaining({ text: 'two', filePaths: [] }))
  send('two')
  expect(posts[2]?.id).toBe(two?.id as string)
  // Once it lands, the same words are a new post.
  await act(() => posts[2]?.land())
  send('two')
  expect(posts[3]?.id).not.toBe(two?.id as string)
  const previous = posts[3]

  send('three')
  send('three')
  expect(posts).toHaveLength(5)
  // A newer message can also finish first. Neither success should clear
  // another in-flight post or read an already-cleared retry reference.
  await act(() => posts[4].land())
  await act(() => previous.land())
  expect(refresh).toHaveBeenCalledTimes(4)
  send('first')
  send('last')
  await act(() => posts[5].fail(new Error('offline')))
  await act(() => posts[6].land())
  send('first')
  expect(posts[7].id).toBe(posts[5].id)
  await act(() => posts[7].land())
  await act(() => root.unmount())
})
