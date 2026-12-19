import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  allCredentialAccess,
  defaultCredentialAccess,
  normalizeCredentialOptions,
} from './credentialAccess.ts'
import { teamIdentityOf } from './personalIdentity.ts'

test('new selections use Composio IDs and ignore old OAuth credentials', () => {
  const options = normalizeCredentialOptions({
    personalCredentials: [{ provider: 'github', login: 'old-account' }],
    composioConnections: [
      { id: 'account', toolkit: 'github', scope: 'personal', label: 'GitHub', logo: '' },
    ],
  })

  assert.deepEqual(defaultCredentialAccess(options).personalCredentialIds, [])
  assert.deepEqual(defaultCredentialAccess(options).composioConnectionIds, [])
  assert.deepEqual(allCredentialAccess(options).personalCredentialIds, [])
  assert.deepEqual(allCredentialAccess(options).composioConnectionIds, ['account'])
})

test('reading stored identity fields preserves explicit empty lists and previous selections', () => {
  assert.deepEqual(teamIdentityOf({ teamIdentity: [], personalCredentialIds: ['linear'] }), {
    teamIdentity: [],
    personalCredentialIds: ['linear'],
  })
  assert.deepEqual(teamIdentityOf({ personalCredentialIds: [] }), { personalCredentialIds: [] })
  assert.deepEqual(teamIdentityOf(undefined), {})
})
