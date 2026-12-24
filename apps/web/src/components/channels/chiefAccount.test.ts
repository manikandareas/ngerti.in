import assert from 'node:assert/strict'
import { test } from 'node:test'

import { activeAccount, suggestedAccount } from './chiefAccount.ts'

import type { RuntimeInstance } from '../../types/runtime'

const own = { id: 'codex' } as RuntimeInstance
const keyed = {
  id: 'pi#key:work',
  apiKeyOf: { runtimeId: 'pi', connectionId: 'work', scope: 'org' },
} as RuntimeInstance

test('an account is suggested only when it is the one unambiguous match', () => {
  assert.equal(suggestedAccount({ options: [own] }), 'codex')
  assert.equal(suggestedAccount({ options: [own, keyed] }), undefined)
  assert.equal(suggestedAccount({ options: [own, keyed], saved: 'codex' }), 'codex')
  assert.equal(suggestedAccount({ options: [own], saved: 'gone' }), undefined)
  // The same grant, last used on another computer.
  assert.equal(suggestedAccount({ options: [keyed], saved: 'org-pi#key:work' }), keyed.id)
  assert.equal(suggestedAccount({ options: [own, keyed], saved: 'org-pi#key:work' }), undefined)
})

test('Ngertiin AI is suggested only for a Bot set up with it, and never replaced', () => {
  const offer = { connectionId: 'managed' }

  assert.equal(suggestedAccount({ options: [own], offer, managedOffer: offer }), 'managed')
  assert.equal(suggestedAccount({ options: [own], offer, saved: 'codex' }), undefined)
})

test('a bound Bot uses its own runtime and key, whatever is selected', () => {
  const options = [own, keyed]

  assert.equal(activeAccount(options, {}, 'codex'), own)
  assert.equal(activeAccount(options, {}), undefined)
  assert.equal(
    activeAccount(options, { setupRuntimeId: 'pi', setupConnectionId: 'work' }, 'codex'),
    keyed,
  )
  assert.equal(activeAccount(options, { setupRuntimeId: 'pi' }, 'codex'), undefined)
})
