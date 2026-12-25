import assert from 'node:assert/strict'
import { test } from 'node:test'

import { boundRuntime } from './boundRuntime.ts'
import { chosenAccount, planAccount, withPlanAccount } from './planAccount.ts'
import { selectorBoxes } from './selectorBoxes.ts'

import type { RuntimeTab } from './sessionRuntimeContext'
import type { CloudSummary } from '../../../api/cloud'
import type { RuntimeInstance } from '../../../types/runtime'

const summary = (over: object = {}) =>
  ({
    offer: { connectionId: 'plan' },
    actions: { managedAI: true, provision: true },
    computer: null,
    ...over,
  }) as unknown as CloudSummary

function listedPlan() {
  const plan = planAccount(summary())

  assert.ok(plan)

  return plan
}

const ready = {
  id: 'device#key:plan',
  apiKeyOf: { managed: true, runtimeId: 'device', connectionId: 'plan', scope: 'personal' },
} as RuntimeInstance
const own = { id: 'own', provider: 'codex', status: 'active' } as RuntimeInstance

test('the plan is offered while its Computer can start or is starting, never otherwise', () => {
  const off = { managedAI: true, provision: false }

  assert.equal(planAccount(summary())?.apiKeyOf?.connectionId, 'plan')
  assert.ok(planAccount(summary({ actions: off, computer: { state: 'provisioning' } })))
  assert.equal(planAccount(summary({ actions: off })), undefined)
  assert.equal(planAccount(summary({ actions: off, computer: { state: 'deleting' } })), undefined)
  assert.equal(planAccount(summary({ actions: { managedAI: false, provision: true } })), undefined)
  assert.equal(planAccount(summary({ offer: null })), undefined)
  assert.equal(planAccount(undefined), undefined)
})

test('the choice stays on the plan as its Computer comes and goes, and never changes payer', () => {
  const plan = listedPlan()

  assert.deepEqual(withPlanAccount([own], plan), [own, plan])
  assert.deepEqual(withPlanAccount([own, ready], plan), [own, ready])
  assert.equal(chosenAccount([own, ready], plan.id), ready)
  assert.equal(chosenAccount([own, plan], ready.id), plan)
  assert.equal(chosenAccount([own], plan.id), undefined)
  assert.equal(chosenAccount([ready], 'gone'), undefined)
})

test('the picker shows the plan under its private Computer, not the team’s cloud', () => {
  const [group] = selectorBoxes([listedPlan()])

  assert.equal(group.label, 'Private Computer')
  assert.equal(group.category, undefined)
  assert.equal(group.unavailable, null)
})

test('an open plan Task keeps its account while its Computer is away, and only its own does', () => {
  const plan = listedPlan()
  const tab = { runtimeId: 'device', providerConnectionId: 'plan' } as RuntimeTab
  const current = (over: Partial<RuntimeTab>) =>
    boundRuntime({ ...tab, ...over }, [], undefined, false, plan).current

  assert.deepEqual(current({}), { ...plan, id: 'device' })
  assert.equal(current({ foreign: true }), undefined)
  assert.equal(current({ providerConnectionId: 'own-key' }), undefined)
  assert.equal(current({ providerConnectionId: undefined }), undefined)
})
