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

type Post = {
  text: string
  id: string
  land: (operationId?: string) => void
  fail: (error: Error) => void
}
const posts: Post[] = []

mock.module('../../api', () => ({
  api: {
    agentPostChannelMessage: (_channel: string, _team: string, text: string, id: string) =>
      new Promise((resolve, fail) => {
        posts.push({ text, id, land: (operationId) => resolve({ id, operationId }), fail })
      }),
  },
}))
mock.module('../agent/panel/attachments', () => ({ makeAttachmentTurn: mock() }))
mock.module('../ui/toast', () => ({ toast: { apiError: mock() } }))

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { useChannelSend } = await import('./useChannelSend')
const { useSendingPosts } = await import('./useSendingPosts')

test('an earlier post landing keeps the id a later, failed one retries with', async () => {
  const client = new QueryClient()
  const cloud = ['cloud', 'team', 'summary']

  client.setQueryData(cloud, {})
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
      <QueryClientProvider client={client}>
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
  expect(client.getQueryState(cloud)?.isInvalidated).toBe(false)
  await act(() => two?.fail(new Error('offline')))
  expect(restore).toHaveBeenCalledWith(expect.objectContaining({ text: 'two', filePaths: [] }))
  send('two')
  expect(posts[2]?.id).toBe(two?.id as string)
  // Once it lands, the same words are a new post.
  await act(() => posts[2]?.land('operation'))
  expect(client.getQueryState(cloud)?.isInvalidated).toBe(true)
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

test('only an acknowledged post bridges the gap to runtime, and a reply clears it', async () => {
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const post = { id: 'sent', role: 'user' as const, parts: [] }
  let pending = false

  function Harness({ queued, last, idle }: { queued: boolean; last?: string; idle: boolean }) {
    pending = useSendingPosts(
      last ? [{ ...post, id: last }] : [],
      queued ? [post] : [],
      idle,
    ).pendingPost

    return null
  }
  const show = async (queued: boolean, last?: string, idle = true) => {
    await act(() => root.render(<Harness queued={queued} last={last} idle={idle} />))

    return pending
  }

  expect(await show(true)).toBe(true)
  expect(await show(false)).toBe(false)
  expect(await show(true, post.id)).toBe(true)
  expect(await show(false, post.id)).toBe(true)
  expect(await show(false, 'reply')).toBe(false)
  expect(await show(true)).toBe(true)
  expect(await show(false, post.id, false)).toBe(false)
  expect(await show(false, post.id)).toBe(false)
  await act(() => root.unmount())
})
