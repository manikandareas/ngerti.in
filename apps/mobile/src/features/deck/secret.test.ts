import { runTurn } from '../../api/turn'

import { saveSecrets } from './secret'

import type { Decision } from './decisions'
import type { Api } from '../../api/client'

jest.mock('../../api/turn', () => ({ runTurn: jest.fn() }))
const turn = jest.mocked(runTurn)

const decision = (request: object) =>
  ({
    sessionId: 's1',
    teamId: 't1',
    request: { id: 'r1', secretName: 'STRIPE_KEY', ...request },
  }) as Decision

function server() {
  const send = jest.fn((_method: string, _path: string, { name }: { name: string }) =>
    Promise.resolve({ path: `/secrets/${name}` }),
  )

  return { send, api: { send } as unknown as Api }
}

beforeEach(() => {
  turn.mockReset()
  turn.mockResolvedValue('stopped')
})

test('the Bot is told where the value is, never the value', async () => {
  const { api, send } = server()

  await saveSecrets(api, decision({}), [{ name: 'STRIPE_KEY', value: 'sk_live_1' }])

  expect(send).toHaveBeenCalledWith('POST', '/agent/conversations/s1/secrets?teamId=t1', {
    name: 'STRIPE_KEY',
    value: 'sk_live_1',
  })
  const [{ body }] = turn.mock.calls[0]

  expect(body).toMatchObject({ id: 's1', teamId: 't1', decisionReplyTo: 'r1' })
  expect(JSON.stringify(body)).toContain('🔒 STRIPE_KEY saved to /secrets/STRIPE_KEY')
  expect(JSON.stringify(body)).not.toContain('sk_live_1')
})

test('a form names one file per field', async () => {
  const { api } = server()
  const fields = [
    { name: 'user', label: 'User' },
    { name: 'pin', label: 'PIN' },
  ]

  await saveSecrets(api, decision({ fields }), [
    { name: 'user', value: 'a' },
    { name: 'pin', value: 'b' },
  ])

  expect(JSON.stringify(turn.mock.calls[0][0].body)).toContain(
    'these files, one per field:\\nuser: /secrets/user\\npin: /secrets/pin',
  )
})

test('nothing is told when a value was not saved, and a refused message rejects', async () => {
  const { api, send } = server()

  send.mockRejectedValueOnce(new Error('no'))
  await expect(
    saveSecrets(api, decision({}), [{ name: 'STRIPE_KEY', value: 'x' }]),
  ).rejects.toThrow()
  expect(turn).not.toHaveBeenCalled()

  turn.mockResolvedValue('failed')
  await expect(
    saveSecrets(api, decision({}), [{ name: 'STRIPE_KEY', value: 'x' }]),
  ).rejects.toThrow()
})
