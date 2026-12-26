import { auditRows, said } from './audit'
import { fileRows } from './files'
import { loginRows } from './logins'
import { memberRows, pendingRows } from './members'
import { deviceName, sessionRows } from './security'
import { meters, week } from './usage'

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('../../api/hooks', () => ({}))
jest.mock('../../api/files', () => ({}))
jest.mock('../../api/client', () => ({}))
jest.mock('../../kit/use-now', () => ({}))
jest.mock('./query', () => ({}))
jest.mock('./roles', () => jest.requireActual('./roles'))

const window = { id: '5h', label: '5-hour', usedPercent: 40, resetsAt: '2026-12-25T11:00:00Z' }
const quota = { runtimeId: 'a', provider: 'codex', available: true, windows: [window] }

test('a meter without a limit has no share, and one account is counted once', () => {
  const rows = meters(
    [
      { ...quota, accountKey: 'k' },
      { ...quota, runtimeId: 'b', accountKey: 'k' },
      { runtimeId: 'c', provider: 'claude-code', available: false, windows: [] },
    ],
    [{ id: 'a', label: 'Codex' }],
    {
      meters: [
        {
          unit: 'ai_nano_usd',
          included: 0,
          posted: 0,
          spent: 0,
          held: 0,
          available: 0,
          threshold: null,
        },
      ],
      period: null,
    },
  )

  expect(rows.map(({ id, share }) => [id, share])).toEqual([
    ['a/5h', 0.4],
    ['c', undefined],
    ['cloud/ai_nano_usd', undefined],
  ])
  expect(rows[0]).toMatchObject({ name: 'Codex', window: '5-hour', resetsAt: window.resetsAt })
})

test('an agent that could be read speaks for its account, wherever it is listed', () => {
  const unread = { ...quota, accountKey: 'k', available: false, windows: [] }

  expect(
    meters(
      [
        { ...unread, offline: true },
        { ...quota, runtimeId: 'b', accountKey: 'k' },
      ],
      [],
      null,
    ).map(({ id, share }) => [id, share]),
  ).toEqual([['b/5h', 0.4]])
  expect(meters([unread, { ...unread, runtimeId: 'b' }], [], null)).toHaveLength(1)
})

test('an agent without a reading explains whether it can report usage', () => {
  const quota = { provider: 'a', available: false, windows: [] }

  expect(
    meters(
      [
        { ...quota, runtimeId: 'r1', reason: 'Sign in to Claude' },
        { ...quota, runtimeId: 'r2', reason: 'OpenCode does not report usage' },
        { ...quota, runtimeId: 'r3', reason: 'Connection failed' },
      ],
      [],
      null,
    ).map((row) => row.unavailable),
  ).toEqual(['signedOut', 'unsupported', 'unknown'])
})

test('seven days end today on this phone and a quiet day is zero', () => {
  const today = new Date(2026, 11, 25)
  // Early in the morning, when it can still be yesterday in UTC.
  const rows = week(
    [{ keys: { time: today.toISOString() }, totalTokens: 2 }],
    new Date(2026, 11, 25, 1).getTime(),
  )

  expect(rows).toHaveLength(7)
  expect(rows[0]).toEqual({ at: new Date(2026, 11, 19).getTime(), tokens: 0 })
  expect(rows[6]).toEqual({ at: today.getTime(), tokens: 2 })
})

test('an Administrator removes others, never themself or the owner', () => {
  const member = (id: string) => ({
    id,
    name: id,
    email: id,
    avatarURL: '',
    role: 'EDITOR' as const,
  })
  const people = [member('me'), member('owner'), member('other')]
  const viewer = { userId: 'me', ownerId: 'owner' }

  expect(
    memberRows(people, { ...viewer, role: 'ADMINISTRATOR' }).map((row) => row.canRemove),
  ).toEqual([false, false, true])
  expect(memberRows(people, { ...viewer, role: 'EDITOR' }).some((row) => row.canRemove)).toBe(false)

  const invitation = { id: '1', inviteeEmail: 'a@b.c', role: 'VIEWER' as const, invitedAt: 'now' }

  expect(
    pendingRows([invitation, { ...invitation, id: '2', rejectedAt: 'then' }], 'VIEWER'),
  ).toMatchObject([{ id: '1', canCancel: false }])
})

test('only ready files and live logins are listed, this device first', () => {
  const file = { id: 'f', fileName: 'a.pdf', size: 1, contentType: null, status: 'ready' }

  expect(
    fileRows([
      {
        groupId: 'g',
        createdAt: 'c',
        expiresAt: 'e',
        files: [file, { ...file, id: 'p', status: 'pending' }],
      },
    ]).map((row) => [row.id, row.groupId, row.name]),
  ).toEqual([['f', 'g', 'a.pdf']])

  const login = {
    id: '1',
    name: 'Portal',
    origin: 'https://portal.example.com',
    maskedUsername: 'a•••',
    device: 'box',
    status: 'enabled' as const,
  }

  expect(loginRows([login, { ...login, id: '2', status: 'deleted' }])).toMatchObject([
    { id: '1', site: 'portal.example.com', account: 'a•••' },
  ])

  const session = { lastUsedAt: 't', client: null, userAgent: null, city: null, country: null }

  expect(
    sessionRows([
      { ...session, id: 'a', current: false },
      { ...session, id: 'b', current: true },
    ]).map((row) => row.id),
  ).toEqual(['b', 'a'])
})

test('an audit row says who, on what, in which chat', () => {
  const [row] = auditRows({
    events: [
      {
        v: 1,
        eventId: 'e',
        seq: 1,
        ts: 't',
        type: 'tool_call_intent',
        actor: { userId: 'u', teamId: 't' },
        session: {
          conversationId: 's',
          requestId: null,
          streamId: null,
          toolCallId: null,
          modelId: null,
        },
        payload: { toolName: 'bash' },
        payloadHash: '',
        prevHash: '',
        entryHash: '',
      },
    ],
    users: { u: { name: 'Vina', username: 'vina', avatarURL: '' } },
    conversations: { s: { title: 'Release' } },
    nextCursor: null,
  })

  expect(row).toMatchObject({ actor: 'Vina', target: 'bash', chat: 'Release', sessionId: 's' })
})

test('an audit event reads as a sentence, and an unknown one keeps its name', () => {
  const event = { id: 'e', at: '', kind: 'agent', type: 'user_approval' } as const

  expect(said({ ...event, decision: 'rejected' })).toBe('Denied what a Bot asked')
  expect(said({ ...event, decision: 'approved' })).toBe('Allowed what a Bot asked')
  // Its content is withheld from this person, so it says neither.
  expect(said(event)).toBe('Answered what a Bot asked')
  const skill = { ...event, kind: 'skill', target: 'pdf' } as const

  expect(said({ ...skill, action: 'create' })).toBe('Added the Skill pdf')
  expect(said({ ...skill, action: 'delete_skill' })).toBe('Removed the Skill pdf')
  expect(said({ ...skill, action: 'delete_object' })).toBe('Changed the Skill pdf')
  expect(said({ ...skill, action: 'create', failed: true })).toBe(
    'The Skill pdf could not be added',
  )
  expect(said({ ...event, type: 'tool_call_intent', target: 'bash' })).toBe('Uses bash')
  expect(said({ ...event, type: 'decision.answered' })).toBe('decision answered')
})

test('a device goes by the name a person has for it', () => {
  expect(deviceName({ client: 'ngertiin-ios/1.0.0' })).toBe('Ngertiin on iPhone')
  expect(
    deviceName({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36 Edg/143.0',
    }),
  ).toBe('Edge on Mac')
  expect(deviceName({})).toBe('Another device')
})
