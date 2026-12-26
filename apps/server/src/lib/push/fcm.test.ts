import { expect, test } from 'bun:test'

import { fcmMessage, isDeadFcmToken } from './fcm'

test('FCM data payload preserves guarded routing and lets the app control display', () => {
  const payload = fcmMessage({
    server: 'https://ngertiin.example',
    token: 'opaque',
    userId: 'account',
    teamId: 'team',
    sessionId: 'session',
    title: 'Chat',
    body: 'Done',
    badge: 3,
  })

  expect(payload.message.data).toEqual({
    title: 'Chat',
    message: 'Done',
    categoryId: 'REPLY',
    tag: 'session',
    channelId: 'updates',
    body: JSON.stringify({
      server: 'https://ngertiin.example',
      accountId: 'account',
      teamId: 'team',
      sessionId: 'session',
    }),
    badge: '3',
  })
  expect(payload.message).not.toHaveProperty('notification')
  expect(payload.message.android.ttl).toBe('3600s')
})

test('a subtitle follows the title, since Android shows one title line', () => {
  const payload = fcmMessage({
    token: 'opaque',
    userId: 'account',
    teamId: 'team',
    sessionId: 'channel',
    title: 'Ada',
    subtitle: 'Release',
    body: 'Done',
  })

  expect(payload.message.data).toMatchObject({ title: 'Ada · Release', message: 'Done' })
  expect(payload.message.data).not.toHaveProperty('subtitle')
})

test('a Bot push names its face and runtime; other identities add nothing', () => {
  const base = {
    token: 'opaque',
    userId: 'account',
    teamId: 'team',
    sessionId: 'session',
    title: 'Ada',
    body: 'Done',
  }

  expect(
    JSON.parse(
      fcmMessage({ ...base, agentIdentity: { isBot: true, avatar: '07-ada', provider: 'grok' } })
        .message.data.body,
    ),
  ).toMatchObject({ botAvatar: '07-ada', botProvider: 'grok' })
  expect(
    JSON.parse(
      fcmMessage({ ...base, agentIdentity: { isBot: true, avatar: '07-ada' } }).message.data.body,
    ),
  ).not.toHaveProperty('botProvider')
  for (const agentIdentity of [{ isBot: false }, { isBot: true }, undefined]) {
    const data = JSON.parse(fcmMessage({ ...base, agentIdentity }).message.data.body)

    expect(data).not.toHaveProperty('botAvatar')
    expect(data).not.toHaveProperty('botProvider')
  }
})

test('only the FCM UNREGISTERED error invalidates the registration', () => {
  const error = (errorCode: string) => ({
    error: {
      details: [
        {
          '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError',
          errorCode,
        },
      ],
    },
  })

  expect(isDeadFcmToken(error('UNREGISTERED'))).toBe(true)
  expect(isDeadFcmToken(error('INVALID_ARGUMENT'))).toBe(false)
  expect(isDeadFcmToken(error('SENDER_ID_MISMATCH'))).toBe(false)
  expect(isDeadFcmToken(null)).toBe(false)
})

test('an actionable Android alert is replaced on the silent channel with the same tag and no buttons', () => {
  const base = {
    server: 'https://ngertiin.example',
    token: 'opaque',
    userId: 'account',
    teamId: 'team',
    sessionId: 'dm',
    title: 'Ngertiin',
    body: 'Waiting for your approval',
  }
  const wait = {
    kind: 'permission' as const,
    id: 'wait',
    expiresAt: new Date(Date.now() + 120_000).toISOString(),
  }
  const open = fcmMessage({ ...base, decision: { ...wait, answerToken: 'button' } }).message
  expect(open.data).toMatchObject({
    categoryId: 'NGERTIIN_PERMISSION',
    tag: 'decision:wait',
    channelId: 'decisions',
  })
  expect(JSON.parse(open.data.body).decision).toMatchObject({ ...wait, answerToken: 'button' })
  expect(Object.values(open.data).every((v) => typeof v === 'string')).toBe(true)
  expect(parseInt(open.android.ttl, 10)).toBeLessThanOrEqual(120)
  const disabled = fcmMessage({ ...base, decision: wait }).message
  expect(disabled.data).not.toHaveProperty('categoryId')
  expect(JSON.parse(disabled.data.body).decision).not.toHaveProperty('answerToken')
  const closed = fcmMessage({ ...base, withdrawal: wait.id, body: 'Already answered' }).message
  expect(closed.data).toMatchObject({
    tag: open.data.tag,
    channelId: 'running',
    message: 'Already answered',
  })
  expect(closed.android.collapse_key).toBe(open.android.collapse_key)
  expect(closed.data).not.toHaveProperty('categoryId')
  expect(JSON.parse(closed.data.body)).not.toHaveProperty('decision')
})
