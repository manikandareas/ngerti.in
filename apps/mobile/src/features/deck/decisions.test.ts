import { answerCall, mergeDecisions } from './decisions'
import { titleOf } from './title'

import type { Decision, SignIn, Sources } from './decisions'

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }))

const now = 1_000_000
const iso = (at: number) => new Date(at).toISOString()
const permission = (waitId: string, extra = {}) => ({
  waitId,
  kind: 'execute',
  title: 'Bash',
  command: 'npm test',
  askedAt: new Date(now - 1_000).toISOString(),
  expiresAt: new Date(now + 60_000).toISOString(),
  ...extra,
})
const chat = { sessionId: 's', teamId: 't', title: 'Aria' } as never

test('a tool with JSON input is named rather than described as a terminal command', () => {
  const [action, shell] = mergeDecisions(
    {
      conversations: [chat],
      permissions: {
        s: [
          permission('a', {
            kind: 'other',
            title: 'list_goals',
            command: '{"label":"Check"}',
            expiresAt: iso(now + 1000),
          }),
          permission('b'),
        ],
      },
      signIns: [],
    },
    now,
  )

  expect(titleOf(action)).toBe('May it use list_goals?')
  expect(titleOf(shell)).toBe('May it run this command?')
})

test('what expires first comes first, and what expired is gone', () => {
  const question = {
    id: 'q',
    status: 'open',
    category: 'general',
    question: 'Which?',
    askedAt: new Date(0).toISOString(),
  }
  const list = mergeDecisions(
    {
      conversations: [
        {
          ...(chat as object),
          inputRequests: [
            question,
            { ...question, id: 'later', snoozedUntil: new Date(now + 1).toISOString() },
          ],
        } as never,
      ],
      permissions: {
        s: [permission('w'), permission('old', { expiresAt: new Date(now - 1).toISOString() })],
      },
      signIns: [],
    },
    now,
  )

  expect(list.map((d) => d.key)).toEqual(['permission:w', 'question:q'])
})

test('a cut or destructive command cannot be swiped to approve, and never snoozed', () => {
  const of = (extra: object) =>
    mergeDecisions(
      { conversations: [chat], permissions: { s: [permission('w', extra)] }, signIns: [] },
      now,
    )[0]

  expect(of({}).swipe).toEqual({ approve: true, deny: true, snooze: false })
  expect(of({ truncated: true }).swipe.approve).toBe(false)
  expect(of({ command: 'rm -rf /' }).swipe.approve).toBe(false)
  // Nobody may approve what they cannot read.
  expect(of({ command: undefined }).swipe).toEqual({ approve: false, deny: true, snooze: false })
})

const ask = (extra: object) => ({
  id: 'q',
  status: 'open',
  category: 'preference',
  question: 'Which?',
  askedAt: iso(0),
  ...extra,
})
const signIn: SignIn = {
  id: 'i',
  teamId: 't',
  sessionId: 's',
  revision: 3,
  bot: 'Aria',
  work: 'Aria',
  routine: false,
  purpose: 'Read the report',
  origin: 'https://hr.example',
  loginUrl: 'https://hr.example/login',
  device: 'MacBook',
  available: true,
  status: 'pending',
  createdAt: iso(now - 5_000),
  expiresAt: iso(now + 5_000),
  accounts: [{ id: 'c', revision: 4, version: 5, name: 'Work', maskedUsername: 'v•••' }],
}
const merged = (sources: { [K in keyof Sources]?: unknown }) =>
  mergeDecisions(
    { conversations: [chat], permissions: {}, signIns: [], ...sources } as Sources,
    now,
  )
const asked = (extra: object) =>
  merged({ conversations: [{ ...(chat as object), inputRequests: [ask(extra)] }] })[0]

test.each([
  ['question', {}],
  ['question', { category: 'integration' }],
  ['question', { category: 'credential', options: ['Done', 'Skip'] }],
  ['plan', { category: 'approval', planId: '7', options: ['Approve', 'Reject'] }],
  ['secret', { category: 'credential', secretName: 'KEY' }],
  ['secret', { category: 'integration', providers: ['github'] }],
  ['secret', { category: 'integration', credentials: [{ provider: 'personal', id: 'github' }] }],
  ['other', { category: 'approval', skillImport: { name: 'x' } }],
])('it is a %s: %j', (source, extra) => {
  expect(asked(extra)).toMatchObject({
    source,
    swipe: { approve: source === 'plan', deny: true, snooze: source === 'question' },
  })
})

test('a question of a Task carries the face and name of its Bot', () => {
  const list = merged({
    conversations: [
      { sessionId: 'b', teamId: 't', title: 'Aria', avatar: 'pixel-v1', avatarBackground: 'sky' },
      {
        sessionId: 'task',
        teamId: 't',
        title: 'Fix login',
        parentSessionId: 'b',
        inputRequests: [ask({})],
      },
    ],
  })

  expect(list).toMatchObject([
    { sessionId: 'task', bot: { name: 'Aria', avatar: 'pixel-v1', background: 'sky' } },
  ])
})

test("someone else's conversation asks its owner, not this person", () => {
  expect(
    merged({ conversations: [{ ...(chat as object), isOwner: false, inputRequests: [ask({})] }] }),
  ).toEqual([])
})

test('a sign-in waits only until it is decided', () => {
  expect(
    merged({ signIns: [signIn, { ...signIn, id: 'done', status: 'executing' }] }),
  ).toMatchObject([
    {
      key: 'signin:i',
      source: 'signin',
      sessionId: 's',
      teamId: 't',
      bot: { name: 'Aria' },
      title: 'https://hr.example',
      detail: 'Read the report',
      swipe: { approve: false, deny: true, snooze: false },
    },
  ])
})

test('a wait that only the chat can answer is listed without gestures', () => {
  const requests = [
    { waitId: 'r', kind: 'authorization-rule', label: 'Waiting for approval', createdAt: now },
    { waitId: 'p', kind: 'agent-permission', createdAt: now },
    { waitId: 'c', kind: 'client-tool', createdAt: now },
  ]
  const [only, ...rest] = merged({
    conversations: [{ ...(chat as object), runtimeState: { state: 'active', requests } }],
  })

  expect(rest).toEqual([])
  expect(only).toMatchObject({
    key: 'permission:r',
    source: 'other',
    swipe: { approve: false, deny: false, snooze: false },
  })
  expect(answerCall(only, { kind: 'approve' }, now)).toBeNull()
  expect(answerCall(only, { kind: 'deny' }, now)).toBeNull()
})

describe('answerCall', () => {
  const at = '/agent/conversations/s'
  const command = () => merged({ permissions: { s: [permission('w')] } })[0]
  const signedIn = () => merged({ signIns: [signIn] })[0]
  const secret = () => asked({ category: 'credential', secretName: 'KEY' })
  const plan = () => asked({ category: 'approval', planId: '7', updatedAt: iso(9) })
  const cases: [string, () => Decision, Parameters<typeof answerCall>[1], unknown][] = [
    [
      'a command approved',
      command,
      { kind: 'approve' },
      { path: `${at}/permissions/w?teamId=t`, body: { decision: 'approved' } },
    ],
    [
      'a command denied',
      command,
      { kind: 'deny' },
      { path: `${at}/permissions/w?teamId=t`, body: { decision: 'rejected' } },
    ],
    [
      'a linked question answered only from its parent chat',
      () => ({ ...asked({}), originId: 'dm' }),
      { kind: 'reply', choices: ['Blue'] },
      {
        path: `${at}/decisions/q/answer?teamId=t`,
        body: {
          choices: ['Blue'],
          expected: { category: 'preference', version: iso(0), originId: 'dm' },
        },
      },
    ],
    [
      'a question answered',
      () => asked({}),
      { kind: 'reply', choices: ['Blue'] },
      {
        path: `${at}/decisions/q/answer?teamId=t`,
        body: { choices: ['Blue'], expected: { category: 'preference', version: iso(0) } },
      },
    ],
    [
      'a question dismissed',
      () => asked({}),
      { kind: 'deny', reason: 'Not now' },
      {
        path: `${at}/decisions/q/resolve?teamId=t`,
        body: { resolution: 'dismissed', reason: 'Not now' },
      },
    ],
    [
      'a question put off',
      () => asked({}),
      { kind: 'snooze' },
      { path: `${at}/decisions/q/snooze?teamId=t`, body: { until: iso(now + 3_600_000) } },
    ],
    [
      'a plan approved, in its latest version',
      plan,
      { kind: 'approve' },
      {
        path: `${at}/decisions/q/answer?teamId=t`,
        body: { choices: ['Approve'], expected: { category: 'approval', version: iso(9) } },
      },
    ],
    [
      'a plan rejected',
      plan,
      { kind: 'deny' },
      {
        path: `${at}/decisions/q/answer?teamId=t`,
        body: { choices: ['Reject'], expected: { category: 'approval', version: iso(9) } },
      },
    ],
    [
      'a skill refused',
      () => asked({ skillImport: { name: 'x' } }),
      { kind: 'deny' },
      {
        path: `${at}/decisions/q/answer?teamId=t`,
        body: { skillInstall: 'cancel', expected: { category: 'preference', version: iso(0) } },
      },
    ],
    [
      'a sign-in with its only account',
      signedIn,
      { kind: 'approve' },
      {
        path: '/teams/t/credential-access/i/approve',
        body: { revision: 3, credentialId: 'c', credentialRevision: 4, version: 5 },
      },
    ],
    [
      'a sign-in denied',
      signedIn,
      { kind: 'deny' },
      { path: '/teams/t/credential-access/i/deny', body: { revision: 3 } },
    ],
    [
      'a secret refused',
      secret,
      { kind: 'deny' },
      { path: `${at}/decisions/q/resolve?teamId=t`, body: { resolution: 'dismissed' } },
    ],
    ['a secret, which is never an answer', secret, { kind: 'reply', text: 'hunter2' }, null],
    ['a question approved, which says nothing', () => asked({}), { kind: 'approve' }, null],
    [
      'a skill approved, which the chat must do',
      () => asked({ skillImport: { name: 'x' } }),
      { kind: 'approve' },
      null,
    ],
  ]

  test.each(cases)('%s', (_name, decision, choice, call) => {
    expect(answerCall(decision(), choice, now)).toEqual(call)
  })

  test('with several accounts the person must choose', () => {
    const other = { id: 'd', revision: 1, version: 1, name: 'Home', maskedUsername: 'h•••' }
    const [decision] = merged({ signIns: [{ ...signIn, accounts: [...signIn.accounts, other] }] })

    expect(answerCall(decision, { kind: 'approve' }, now)).toBeNull()
    expect(answerCall(decision, { kind: 'approve', account: other }, now)).toMatchObject({
      body: { credentialId: 'd' },
    })
  })
})
