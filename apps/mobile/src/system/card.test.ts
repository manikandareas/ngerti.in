import { cardLink, nextDisplay, readCard, runIds, staleCard } from './card'

const row = {
  id: 's',
  teamId: 't',
  title: 'Rilis',
  phase: 'running',
  activity: 'edit',
  startedAt: 1,
}
const scope = { server: 'https://office.example', accountId: 'me' }
const data = { ...scope, sessions: [row], more: 0, active: 1 }
const parse = (changes: object) => readCard(JSON.stringify({ ...data, ...changes }))

test('reads a scoped card and only uses routing fields in its link', () => {
  const card = parse({})!

  expect(card).toEqual(data)
  expect(runIds(card)).toEqual(['s:1'])
  const url = new URL(cardLink(card))

  expect(Object.fromEntries(url.searchParams)).toEqual({ ...scope, sessionId: 's', teamId: 't' })
})

test('a starting session may lack a clock and a newer step may be unknown', () => {
  const card = parse({
    sessions: [
      {
        ...row,
        phase: 'paused',
        activity: 'dream',
        startedAt: undefined,
        command: 'private',
        face: 'https://example.org/photo',
      },
    ],
  })!

  expect(card.sessions).toEqual([
    { id: 's', teamId: 't', title: 'Rilis', phase: 'unavailable', activity: 'other' },
  ])
  expect(runIds(card)).toEqual([])
  expect(parse({ sessions: Array(5).fill(row), more: 1, active: 6 })).toMatchObject({ more: 3 })
  expect(parse({ sessions: Array(5).fill(row) })?.sessions).toHaveLength(3)
})

test('a dismissed card stays gone across step changes and a late clock until a new run', () => {
  const first = parse({ sessions: [{ ...row, startedAt: undefined }] })!
  const state = nextDisplay(first, null, false)
  const clock = nextDisplay(parse({})!, state, false)
  const another = parse({ sessions: [{ ...row, startedAt: 42 }] })!

  expect(state.dismissed).toBe(false)
  expect(clock.dismissed).toBe(true)
  expect(nextDisplay(parse({})!, clock, false).dismissed).toBe(true)
  expect(nextDisplay(another, clock, false).dismissed).toBe(false)
})

test('out-of-order Android updates cannot undo a start, a step or an end', () => {
  const running = parse({ asOf: 41 })!
  const later = parse({ asOf: 43 })!
  const end = parse({ sessions: [], active: 0, asOf: 42 })!
  const ended = nextDisplay(end, null, false)
  const restarted = nextDisplay(later, ended, false)

  expect(staleCard(running, ended)).toBe(true)
  expect(staleCard({ ...running, asOf: 42 }, ended)).toBe(true)
  expect(staleCard(later, ended)).toBe(false)
  expect(staleCard(end, restarted)).toBe(true)
  expect(staleCard(running, restarted)).toBe(true)
  expect(staleCard(running, null)).toBe(false)
  expect(staleCard(parse({})!, ended)).toBe(true)
})

test('a broken card never reaches a renderer', () => {
  expect(readCard('{')).toBeNull()
  for (const sessions of ['x', [null], [{ ...row, teamId: undefined }], [{ ...row, title: {} }]])
    expect(parse({ sessions })).toBeNull()
})
