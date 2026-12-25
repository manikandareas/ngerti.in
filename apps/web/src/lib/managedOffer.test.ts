import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { managedOffer, refreshPlan } from './managedOffer.ts'
import { queryClient } from './query/client.ts'

const summary = { revision: 4, offer: { connectionId: 'plan', version: 'v1' } }

afterEach(() => queryClient.clear())

test('only the account on offer in this workspace carries its reviewed terms', () => {
  queryClient.setQueryData(['cloud', 'team', 'user', 'summary'], summary)

  assert.deepEqual(managedOffer('team', 'plan'), {
    connectionId: 'plan',
    revision: 4,
    version: 'v1',
  })
  assert.equal(managedOffer('team', 'own-key'), undefined)
  assert.equal(managedOffer('team', undefined), undefined)
  assert.equal(managedOffer('other-team', 'plan'), undefined)
})

test('a managed send refreshes every plan view of its workspace only', () => {
  queryClient.setQueryData(['cloud', 'team', 'user', 'summary'], summary)
  queryClient.setQueryData(['cloud', 'other', 'user', 'summary'], summary)
  refreshPlan('team')

  assert.equal(queryClient.getQueryState(['cloud', 'team', 'user', 'summary'])?.isInvalidated, true)
  assert.equal(
    queryClient.getQueryState(['cloud', 'other', 'user', 'summary'])?.isInvalidated,
    false,
  )
})
