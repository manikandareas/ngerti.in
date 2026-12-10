import { afterEach, describe, expect, test } from 'bun:test'
import { MongoServerError, ObjectId } from 'mongodb'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'

const admin = new ObjectId()
const member = new ObjectId()
let team: Record<string, unknown> | null = null
let invitation: unknown = null
let locked = false

useDb({
  db: () => ({
    collection: (name: string) =>
      ({
        teams: { findOne: () => Promise.resolve(team) },
        team_invitations: {
          findOne: (q: { teamId: ObjectId }) =>
            Promise.resolve(
              (invitation as { teamId?: ObjectId } | null)?.teamId?.equals(q.teamId)
                ? invitation
                : null,
            ),
        },
        instance_setup: {
          insertOne: () => {
            if (locked) throw new MongoServerError({ code: 11000, message: 'dup' })
            locked = true

            return Promise.resolve({})
          },
        },
      })[name] ?? {},
  }),
})

const { assertPersonalComputersAllowed, assertSignupAllowed, canCreateTeam, claimTeamCreation } =
  await import('./policy')
const { orgRuntimeAcpUrl } = await import('./org-runtime')

const org = (extra: Record<string, unknown> = {}) => ({
  _id: new ObjectId(),
  allowedEmailDomains: ['acme.com'],
  members: [
    { userId: admin, role: 'ADMINISTRATOR' },
    { userId: member, role: 'EDITOR' },
  ],
  ...extra,
})

afterEach(() => {
  config.instance.mode = 'multi_tenant'
  team = null
  invitation = null
  locked = false
})

describe('multi_tenant', () => {
  test('keeps every check open', async () => {
    config.instance.mode = 'multi_tenant'
    team = org({ allowPersonalComputers: false })
    expect(await canCreateTeam()).toBe(true)
    await claimTeamCreation()
    await claimTeamCreation()
    await assertSignupAllowed('x@gmail.com')
    await assertPersonalComputersAllowed(member.toHexString())
  })
})

describe('single_org', () => {
  test('first run: anyone signs up, one org is created, then setup locks', async () => {
    config.instance.mode = 'single_org'
    await assertSignupAllowed('x@gmail.com')
    await claimTeamCreation()
    await expect(claimTeamCreation()).rejects.toMatchObject({ code: 'team_creation_disabled' })
  })

  test('after setup: refuses creation and uninvited sign-ups', async () => {
    config.instance.mode = 'single_org'
    team = org()
    expect(await canCreateTeam()).toBe(false)
    await expect(claimTeamCreation()).rejects.toMatchObject({ code: 'team_creation_disabled' })
    await expect(assertSignupAllowed('x@gmail.com')).rejects.toMatchObject({
      code: 'signup_not_allowed',
    })
    await assertSignupAllowed('bob@acme.com')
    invitation = { teamId: new ObjectId(), inviteeEmail: 'x@gmail.com' }
    await expect(assertSignupAllowed('x@gmail.com')).rejects.toMatchObject({
      code: 'signup_not_allowed',
    })
    invitation = { teamId: team._id, inviteeEmail: 'x@gmail.com' }
    await assertSignupAllowed('X@gmail.com')
  })

  test('personal computers policy spares admins', async () => {
    config.instance.mode = 'single_org'
    team = org()
    await assertPersonalComputersAllowed(member.toHexString())
    team = org({ allowPersonalComputers: false })
    await assertPersonalComputersAllowed(admin.toHexString())
    await expect(assertPersonalComputersAllowed(member.toHexString())).rejects.toMatchObject({
      code: 'personal_computers_disabled',
    })
  })
})

test('org runtime ACP url', () => {
  expect(orgRuntimeAcpUrl('http://org-runtime.ngertiin.svc:8080')).toBe(
    'ws://org-runtime.ngertiin.svc:8080/acp',
  )
  expect(orgRuntimeAcpUrl('https://rt.example.com/')).toBe('wss://rt.example.com/acp')
})
