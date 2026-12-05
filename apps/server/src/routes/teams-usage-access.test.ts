// Team usage through the real app, /teams router and its auth
// middleware: what each role's own token reaches. The database is a recorder,
// so each case checks whose rows the route asked for.
import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { NgertiinTeamRole } from '@/lib/identity/types'

const TEAM = '64b5f1c2e4b0a1d2c3e4f5a6'
const ADMIN = '62e6289482f5f9d9408f1a79'
const MEMBER = '62e6289482f5f9d9408f1a7a'
const MEMBER_BY_ROLE = { EDITOR: MEMBER, VIEWER: '62e6289482f5f9d9408f1a7b' }

let role: NgertiinTeamRole = 'VIEWER'
let caller = MEMBER
const asked: { collection: string; query: unknown }[] = []

const recorded = (collection: string) => ({
  find: (query: unknown) => {
    asked.push({ collection, query })

    return { toArray: () => Promise.resolve([]) }
  },
  aggregate: (pipeline: unknown) => {
    asked.push({ collection, query: pipeline })

    return { toArray: () => Promise.resolve([]) }
  },
})

useDb({ db: () => ({ collection: recorded }) })
useIdentity({
  authenticateToken: () =>
    Promise.resolve({ user: { id: caller, email: 'm@example.com', name: 'Member' } } as never),
  getTeamMembership: () => Promise.resolve({ role, team: { id: TEAM } } as never),
  getTeamMembers: () =>
    Promise.resolve([
      { id: ADMIN, name: 'Admin', avatarURL: '' },
      { id: MEMBER, name: 'Member', avatarURL: '' },
      { id: MEMBER_BY_ROLE.VIEWER, name: 'Viewer', avatarURL: '' },
    ] as never),
})

// The whole app, so the route answers as it does in production; loading it
// also gives this suite its own process in CI.
const { app } = await import('@/index-app')

const get = (path: string) =>
  app.request(`/teams/${TEAM}${path}`, { headers: { Authorization: 'Bearer session' } })

beforeEach(() => {
  asked.length = 0
})

const as = (who: string, teamRole: NgertiinTeamRole) => {
  caller = who
  role = teamRole
}

describe.each(['EDITOR', 'VIEWER'] as const)('a member with %s', (teamRole) => {
  const self = MEMBER_BY_ROLE[teamRole]

  beforeEach(() => as(self, teamRole))

  test('reads the whole team’s usage, as an administrator does', async () => {
    expect((await get('/usage')).status).toBe(200)
    const usage = asked.filter((a) => a.collection === 'agent_token_usage')

    expect(usage.length).toBeGreaterThan(0)
    for (const { query } of usage) {
      const match = (query as { $match?: Record<string, unknown> }[])[0]?.$match

      expect(match).toMatchObject({ teamId: TEAM })
      expect(match).not.toHaveProperty('userId')
    }
  })
})

describe('an administrator', () => {
  beforeEach(() => as(ADMIN, 'ADMINISTRATOR'))

  test('reads the whole team’s usage', async () => {
    expect((await get('/usage')).status).toBe(200)
    const usage = asked.filter((a) => a.collection === 'agent_token_usage')

    expect(usage.length).toBeGreaterThan(0)
    for (const { query } of usage) {
      const match = (query as { $match?: Record<string, unknown> }[])[0]?.$match

      expect(match).toMatchObject({ teamId: TEAM })
      expect(match).not.toHaveProperty('userId')
    }
  })
})
