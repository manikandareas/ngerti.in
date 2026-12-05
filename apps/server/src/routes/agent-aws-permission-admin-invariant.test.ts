// Retained AWS binding records must not become selectable agent credentials.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

const TEAM = new ObjectId()
const ACCOUNT = '123456789012'
const BOUNDARY = `arn:aws:iam::${ACCOUNT}:policy/NgertiinSubIdentityBoundary`

const byosDoc = {
  _id: TEAM,
  awsRoles: [
    {
      id: new ObjectId(),
      roleArn: `arn:aws:iam::${ACCOUNT}:role/ngertiin-operator`,
      createdAt: new Date(),
      allowedBoundaryArns: [BOUNDARY],
    },
    {
      id: new ObjectId(),
      roleArn: `arn:aws:iam::${ACCOUNT}:role/ngertiin-breakglass`,
      createdAt: new Date(),
      purpose: 'permission-admin' as const,
      allowedBoundaryArns: [BOUNDARY],
    },
  ],
  awsManagedPrincipals: [
    {
      id: new ObjectId(),
      principalArn: `arn:aws:iam::${ACCOUNT}:user/ngertiin-monitoring/vps-1`,
      label: 'vps-1 monitoring',
      allowedBoundaryArns: [BOUNDARY],
      createdAt: new Date(),
      createdByUserId: 'admin-1',
    },
  ],
  gcpServiceAccounts: [],
  azureAccounts: [],
}

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve(byosDoc),
      find: () => ({ toArray: () => Promise.resolve([]) }),
    }),
  }),
})

const { getAgentCredentialOptions } = await import('./agent/credential-options')

describe('retired AWS bindings stay out of the agent credential surface', () => {
  test('neither operator nor permission-admin roles are offered as credentials', async () => {
    const options = await getAgentCredentialOptions(TEAM.toHexString(), 'u1')

    expect(options.awsRoles).toEqual([])
  })

  test('a registered managed principal is never offered as a credential', async () => {
    const options = await getAgentCredentialOptions(TEAM.toHexString(), 'u1')
    const serialized = JSON.stringify(options)

    expect(serialized).not.toContain('ngertiin-monitoring/vps-1')
  })
})
