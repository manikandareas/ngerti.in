import { appRows, checkConnection, matches, skillRows } from './market'

jest.mock('../../api/hooks', () => ({}))
jest.mock('./query', () => ({ teamPath: (team: string) => `/teams/${team}` }))
jest.mock('./roles', () => jest.requireActual('./roles'))

const toolkit = (slug: string) => ({ slug, name: slug, description: `${slug} app`, logo: 'l' })
const connection = (id: string, extra: object) => ({
  id,
  toolkit: 'gmail',
  label: 'Gmail',
  logo: 'l',
  scope: 'personal' as const,
  status: 'active' as const,
  ...extra,
})

test('apps say connected, waiting for sign-in, or neither, once each', () => {
  const rows = appRows(
    [toolkit('github'), toolkit('gmail'), toolkit('linear')],
    [
      connection('1', { status: 'pending' }),
      connection('2', {}),
      connection('3', { toolkit: 'linear', label: 'Linear', status: 'pending' }),
      connection('4', { toolkit: 'mine', label: 'My server', scope: 'team' }),
    ],
    '',
  )

  expect(rows.map(({ id, state, connectionId }) => [id, state, connectionId])).toEqual([
    ['gmail', 'connected', '2'],
    ['linear', 'signIn', '3'],
    ['mine', 'connected', '4'],
    ['github', 'off', undefined],
  ])
  expect(appRows([], [connection('1', {})], 'linear')).toEqual([])
})

test('checking an unfinished sign-in reuses its existing connection', async () => {
  const send = jest
    .fn()
    .mockResolvedValueOnce({ status: 'pending' })
    .mockResolvedValueOnce({ status: 'active' })

  await expect(checkConnection({ send }, 't', '1')).resolves.toBe(false)
  await expect(checkConnection({ send }, 't', '1')).resolves.toBe(true)
  expect(send.mock.calls).toEqual(Array(2).fill(['POST', '/teams/t/composio-connectors/1/refresh']))
})

test('a featured app is found by any word the server would find it by', () => {
  const drive = {
    ...toolkit('googledrive'),
    name: 'Google Drive',
    description: 'Cloud storage',
    categories: [{ name: 'Documents' }],
  }

  for (const search of ['', 'googledrive', 'drive  google', 'Documents', 'storage google'])
    expect(matches(drive, search)).toBe(true)
  expect(matches(drive, 'google mail')).toBe(false)
})

test('a team Skill is removed by an Administrator only, a personal one by its owner', () => {
  const skill = (name: string) => ({ name, description: null })

  expect(skillRows([skill('a')], [skill('b')], 'EDITOR').map((row) => row.canRemove)).toEqual([
    true,
    false,
  ])
  expect(skillRows([], [skill('b')], 'ADMINISTRATOR')[0]).toMatchObject({
    id: 'team/b',
    canRemove: true,
  })
})
