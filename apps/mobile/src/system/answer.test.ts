import { answerFromNotification } from './answer'

const known = [{ server: 'https://office.example', accountId: 'me', teamId: 't' }]
const send = jest.fn()
const press = (actionIdentifier = 'deny', change = {}, userText?: string) => ({
  actionIdentifier,
  userText,
  notification: {
    request: {
      content: {
        data: {
          ...known[0],
          sessionId: 's',
          decision: { id: 'wait', kind: 'permission', answerToken: 'one-use' },
          ...change,
        },
      },
    },
  },
})

beforeEach(() => send.mockReset().mockResolvedValue(new Response('{"ok":true}')))

test('only a matching signed-in destination gets the single decision, with no session', async () => {
  expect(await answerFromNotification(press(), known, send)).toBe('sent')
  const [url, options] = send.mock.calls[0]

  expect(url).toBe('https://office.example/push/answers')
  expect(options).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' })
  expect(JSON.parse(options.body)).toEqual({ decision: 'rejected', token: 'one-use' })
  expect(new Headers(options.headers).has('authorization')).toBe(false)
})

test('Android opens approvals, missing grants, mismatched actions and unknown origins', async () => {
  for (const response of [
    press('approve'),
    press('deny', { decision: null }),
    press('deny', { server: 'https://elsewhere.example' }),
    press('deny', { accountId: 'them' }),
    press('reply', {}, 'hello'),
    press('default'),
  ])
    expect(await answerFromNotification(response, known, send)).toBe('open-app')
  expect(send).not.toHaveBeenCalled()
})

test('a reply sends one line of text only to a question', async () => {
  const question = { decision: { id: 'q', kind: 'question', answerToken: 'grant' } }

  expect(await answerFromNotification(press('reply', question, ' Happy '), known, send)).toBe(
    'sent',
  )
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ token: 'grant', text: 'Happy' })
  for (const text of [' ', 'x'.repeat(4001)])
    expect(await answerFromNotification(press('reply', question, text), known, send)).toBe(
      'open-app',
    )
  expect(send).toHaveBeenCalledTimes(1)
})

test('a spent answer differs from a lost reply, and a failure is never retried', async () => {
  send.mockResolvedValueOnce(new Response(null, { status: 410 }))
  send.mockRejectedValueOnce(new TypeError('offline'))
  send.mockResolvedValueOnce(new Response('{}'))
  expect(await answerFromNotification(press(), known, send)).toBe('expired')
  expect(await answerFromNotification(press(), known, send)).toBe('failed')
  expect(await answerFromNotification(press(), known, send)).toBe('failed')
  expect(send).toHaveBeenCalledTimes(3)
})
