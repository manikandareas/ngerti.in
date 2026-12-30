import { describe, expect, test } from 'bun:test'

import { MEMBERSHIP_RECHECK_MS, conversationChangesBody } from './conversation-changes'

import type {
  ChangedBoardResource,
  ChangedConversation,
  ChangedProjectRegistry,
} from './conversation-changes'

import type { PrivateReplyChange } from './conversation-change-types'

type TestResource =
  ChangedConversation | ChangedProjectRegistry | ChangedBoardResource | PrivateReplyChange

const TEAM = 'team-a'
const VIEWER = 'viewer'

/** One member's stream, with the changes it hears pushed by hand. */
function open(options: { isMember?: () => Promise<boolean>; clock?: { at: number } } = {}) {
  let listener: ((resource: TestResource) => void) | undefined
  let unavailable: (() => void) | undefined
  let unsubscribed = false
  const clock = options.clock ?? { at: 0 }
  const body = conversationChangesBody({
    teamId: TEAM,
    viewerId: VIEWER,
    subscribe: (_team, next, fail) => {
      listener = next
      unavailable = fail

      return () => {
        unsubscribed = true
      }
    },
    isMember: options.isMember ?? (() => Promise.resolve(true)),
    heartbeatMs: 60_000,
    now: () => clock.at,
  })
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let done = false
  const pump = (async () => {
    for (;;) {
      const chunk = await reader.read()

      if (chunk.done) {
        done = true

        return
      }
      text += decoder.decode(chunk.value)
    }
  })()

  return {
    change: (conversation: Partial<ChangedConversation>) =>
      listener?.({ sessionId: 's', userId: 'owner', teamId: TEAM, ...conversation }),
    boardChange: (board: Omit<ChangedBoardResource, 'boardChanged'>) =>
      listener?.({ boardChanged: true, ...board }),
    project: (project: Partial<ChangedProjectRegistry>) =>
      listener?.({ projectRegistry: true, teamId: TEAM, ownerId: VIEWER, ...project }),
    draft: (change: PrivateReplyChange) => listener?.(change),
    frames: () => [...text.matchAll(/^data: (.+)$/gm)].map((match) => JSON.parse(match[1]!)),
    settle: () => new Promise((resolve) => setTimeout(resolve, 5)),
    heard: () =>
      [...text.matchAll(/^data: (.+)$/gm)].map(
        (match) => JSON.parse(match[1]!).sessionId as string,
      ),
    ended: () => done,
    fail: () => unavailable?.(),
    unsubscribed: () => unsubscribed,
    close: async () => {
      await reader.cancel()
      await pump
    },
  }
}

describe('conversation changes, as one member hears them', () => {
  test('a failed change source ends the SSE reader instead of emitting idle heartbeats', async () => {
    const stream = open()

    stream.fail()
    await stream.settle()
    expect(stream.ended()).toBe(true)
    expect(stream.unsubscribed()).toBe(true)
  })

  test('only the owner in this team receives a private Bot reply preview', async () => {
    const stream = open()
    const replyPreview = { botId: 'bot', id: 'draft', text: 'Hello' }
    const draft = { sessionId: 'dm', teamId: TEAM, ownerId: VIEWER, replyPreview }

    stream.draft({ ...draft, teamId: 'other-team' })
    stream.draft({ ...draft, ownerId: 'other-user' })
    stream.draft(draft)
    await stream.settle()
    expect(stream.frames()).toEqual([{ sessionId: 'dm', replyPreview }])
    await stream.close()
  })

  test.each([true, false])(
    'drafts waiting for membership keep only the latest text (member %s)',
    async (member) => {
      const clock = { at: 0 }
      const check = Promise.withResolvers<boolean>()
      const stream = open({ clock, isMember: () => check.promise })

      clock.at = MEMBERSHIP_RECHECK_MS
      for (let i = 0; i < 100; i++) {
        stream.draft({
          teamId: TEAM,
          ownerId: VIEWER,
          sessionId: 'dm',
          replyPreview: { botId: 'bot', id: 'draft', text: 'x'.repeat(1800 + i) },
        })
      }
      stream.change({ sessionId: 'other', userId: VIEWER })
      await stream.settle()
      expect(stream.heard()).toEqual([])
      expect(stream.unsubscribed()).toBe(false)
      check.resolve(member)
      await stream.settle()
      expect(stream.ended()).toBe(!member)
      expect(stream.heard()).toEqual(member ? ['other', 'dm'] : [])
      if (member)
        expect(stream.frames().find((frame) => frame.replyPreview)?.replyPreview.text).toHaveLength(
          1899,
        )
      await stream.close()
    },
  )

  test('a transcript update supersedes queued text before the membership check finishes', async () => {
    const clock = { at: 0 }
    const check = Promise.withResolvers<boolean>()
    const stream = open({ clock, isMember: () => check.promise })

    clock.at = MEMBERSHIP_RECHECK_MS
    stream.draft({
      teamId: TEAM,
      ownerId: VIEWER,
      sessionId: 'dm',
      replyPreview: { botId: 'bot', id: 'draft', text: 'Provisional' },
    })
    stream.change({ sessionId: 'dm', userId: VIEWER, transcriptUpdatedAt: new Date(100) })
    check.resolve(true)
    await stream.settle()
    expect(stream.frames()).toEqual([{ sessionId: 'dm', revision: new Date(100).toISOString() }])
    await stream.close()
  })

  test('a draft burst leaves capacity for a transcript update on a slow connection', async () => {
    const stream = open()

    for (let i = 0; i < 100; i++)
      stream.draft({
        teamId: TEAM,
        ownerId: VIEWER,
        sessionId: 'dm',
        replyPreview: { botId: 'bot', id: 'draft', text: 'y'.repeat(1800 + i) },
      })
    stream.change({ sessionId: 'dm', userId: VIEWER, transcriptUpdatedAt: new Date(100) })
    await stream.settle()
    expect(stream.ended()).toBe(false)
    expect(stream.frames().at(-1)).toEqual({
      sessionId: 'dm',
      revision: new Date(100).toISOString(),
    })
    await stream.close()
  })

  test('registry hints are owner-only and carry no project metadata or identifiers', async () => {
    const stream = open()

    stream.project({ ownerId: 'other' })
    stream.project({ teamId: 'other-team' })
    stream.project({})
    stream.change({ sessionId: 'own-task', userId: VIEWER, workspaceChanged: true })
    stream.change({ sessionId: 'shared-task', generalAccess: 'view', workspaceChanged: true })
    await stream.settle()
    expect(stream.frames()).toEqual([
      { projectRegistry: true },
      { sessionId: 'own-task', revision: '', workspaceChanged: true },
      { sessionId: 'shared-task', revision: '' },
    ])
    await stream.close()
  })

  test('activity only refreshes listed chats and never exposes private chief activity', async () => {
    const stream = open()

    stream.change({ sessionId: 'mine', userId: VIEWER, listingChanged: true })
    stream.change({ sessionId: 'joined', participantIds: [VIEWER], listingChanged: true })
    stream.change({ sessionId: 'unlisted', generalAccess: 'view', listingChanged: true })
    stream.change({ sessionId: 'private', chiefPrivate: true, listingChanged: true })
    await stream.settle()
    expect(stream.frames()).toEqual([
      { sessionId: 'mine', revision: '', listingChanged: true },
      { sessionId: 'joined', revision: '', listingChanged: true },
      { sessionId: 'unlisted', revision: '' },
    ])
    await stream.close()
  })

  test('work and read receipts can refresh separately without revealing private read markers', async () => {
    const stream = open()

    stream.change({ sessionId: 'task', userId: VIEWER, workOnly: true })
    stream.change({ sessionId: 'own', userId: VIEWER, listingChanged: true, listingOnly: true })
    stream.change({
      sessionId: 'other',
      generalAccess: 'view',
      listingChanged: true,
      listingOnly: true,
    })
    await stream.settle()
    expect(stream.frames()).toEqual([
      { sessionId: 'task', revision: '', workOnly: true },
      { sessionId: 'own', revision: '', listingChanged: true, listingOnly: true },
      { sessionId: 'other', revision: '' },
    ])
    await stream.close()
  })

  test("another member's private Task is never heard of", async () => {
    const stream = open()

    stream.change({ sessionId: 'private-task', generalAccess: 'none' })
    await stream.settle()
    expect(stream.heard()).toEqual([])
    await stream.close()
  })

  test("another team's conversation is never heard of", async () => {
    const stream = open()

    stream.change({ sessionId: 'elsewhere', teamId: 'team-b', generalAccess: 'view' })
    await stream.settle()
    expect(stream.heard()).toEqual([])
    await stream.close()
  })

  test('what the member may read is heard of: theirs, shared with them, or with the team', async () => {
    const stream = open()

    stream.change({ sessionId: 'own', userId: VIEWER, generalAccess: 'none' })
    stream.change({ sessionId: 'invited', generalAccess: 'none', participantIds: [VIEWER] })
    stream.change({ sessionId: 'team-chat', kind: 'channel', generalAccess: 'reply' })
    await stream.settle()
    expect(stream.heard()).toEqual(['own', 'invited', 'team-chat'])
    await stream.close()
  })

  test('a chat made private after it was shared is no longer heard of', async () => {
    const stream = open()

    stream.change({ sessionId: 'chat', generalAccess: 'view' })
    stream.change({ sessionId: 'chat', generalAccess: 'none' })
    await stream.settle()
    expect(stream.heard()).toEqual(['chat'])
    await stream.close()
  })

  test('a member removed from the team hears nothing more within 30 s, and the stream ends', async () => {
    const clock = { at: 0 }
    let member = true
    const stream = open({ clock, isMember: () => Promise.resolve(member) })

    stream.change({ sessionId: 'before', generalAccess: 'view' })
    await stream.settle()
    member = false
    clock.at = MEMBERSHIP_RECHECK_MS
    stream.change({ sessionId: 'after', generalAccess: 'view' })
    await stream.settle()
    expect(stream.heard()).toEqual(['before'])
    expect(stream.ended()).toBe(true)
    expect(stream.unsubscribed()).toBe(true)
  })

  test('a membership check that fails ends the stream rather than keep sending', async () => {
    const clock = { at: 0 }
    const stream = open({ clock, isMember: () => Promise.reject(new Error('db down')) })

    clock.at = MEMBERSHIP_RECHECK_MS
    stream.change({ sessionId: 'chat', generalAccess: 'view' })
    await stream.settle()
    expect(stream.heard()).toEqual([])
    expect(stream.ended()).toBe(true)
  })

  test.each([false, true])(
    'concurrent changes wait behind one membership check (member: %s)',
    async (member) => {
      const clock = { at: 0 }
      const result = Promise.withResolvers<boolean>()
      let checks = 0
      const stream = open({
        clock,
        isMember: () => {
          checks++

          return result.promise
        },
      })

      clock.at = MEMBERSHIP_RECHECK_MS
      stream.change({ sessionId: 'first', generalAccess: 'view' })
      stream.change({ sessionId: 'second', generalAccess: 'view' })
      await stream.settle()
      expect(stream.heard()).toEqual([])
      expect(checks).toBe(1)
      result.resolve(member)
      await stream.settle()
      expect(stream.heard()).toEqual(member ? ['first', 'second'] : [])
      expect(stream.ended()).toBe(!member)
      await stream.close()
      expect(stream.unsubscribed()).toBe(true)
    },
  )

  test('a burst waiting on membership cannot hold an unbounded queue', async () => {
    const clock = { at: 0 }
    const result = Promise.withResolvers<boolean>()
    const stream = open({ clock, isMember: () => result.promise })

    clock.at = MEMBERSHIP_RECHECK_MS
    for (let index = 0; index < 1_000; index++)
      stream.change({ sessionId: `chat-${index}`, generalAccess: 'view' })
    await stream.settle()
    expect(stream.unsubscribed()).toBe(true)
    result.resolve(true)
    await stream.settle()
    expect(stream.heard()).toEqual([])
  })

  test('delivers team board changes to members and isolates private board changes to their owner', async () => {
    const stream = open()

    stream.boardChange({ teamId: TEAM, boardId: 'team-board', cardId: 'card-1' })
    stream.boardChange({ teamId: TEAM, boardId: 'priv-other', ownerId: 'someone-else' })
    stream.boardChange({ teamId: TEAM, boardId: 'priv-mine', cardId: 'card-2', ownerId: VIEWER })
    stream.boardChange({ teamId: 'other-team', boardId: 'other-team-board' })
    await stream.settle()
    expect(stream.frames()).toEqual([
      { boardChanged: true, boardId: 'team-board', cardId: 'card-1' },
      { boardChanged: true, boardId: 'priv-mine', cardId: 'card-2' },
    ])
    await stream.close()
  })

  test('a stalled reader is detached as soon as its queue fills', async () => {
    let listener: ((resource: TestResource) => void) | undefined
    let unsubscribed = false
    const body = conversationChangesBody({
      teamId: TEAM,
      viewerId: VIEWER,
      subscribe: (_team, next) => {
        listener = next

        return () => {
          unsubscribed = true
        }
      },
      isMember: async () => true,
      heartbeatMs: 60_000,
    })

    for (let index = 0; index < 1_000; index++)
      listener?.({ teamId: TEAM, userId: VIEWER, sessionId: `chat-${index}` })
    expect(unsubscribed).toBe(true)
    const pending = await new Response(body).text()

    expect(pending).toContain('"sessionId":"chat-0"')
    expect(pending).not.toContain('"sessionId":"chat-999"')
    expect(pending.length).toBeLessThan(17 * 1024)
  })
})
