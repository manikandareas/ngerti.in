import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  composerAccount,
  confirmedFor,
  isManagedAccount,
  offerStands,
  runsHere,
  runsOnPlanComputer,
  usesCloud,
} from './composerState.ts'

import type { CloudSummary } from '../../api/cloud'
import type { ComposerProps } from '../agent/panel/composerProps'

const summary = {
  revision: 1,
  offer: { connectionId: 'managed', version: 'v1', runtimeId: 'pi' },
  activeRun: { sessionId: 'bot' },
} as CloudSummary
const picked = (id: string, connectionId?: string, option: object = {}) =>
  composerAccount({
    runtimeControl: {
      sessionId: 'bot',
      value: { id, connectionId },
      options: [{ id, ...option }],
    } as ComposerProps['runtimeControl'],
  })

test('an account is managed by its own mark or by being the one on offer', () => {
  const unmarked = { apiKeyOf: { managed: false, runtimeId: 'pi', connectionId: 'managed' } }

  assert.equal(isManagedAccount(picked('a', undefined, unmarked), summary), true)
  assert.equal(isManagedAccount(picked('a', 'other', { apiKeyOf: { managed: true } })), true)
  assert.equal(isManagedAccount(picked('a', 'other'), summary), false)
  // Neither side names a connection: that is no match.
  assert.equal(isManagedAccount(picked('a')), false)
})

test('an offer stands only for its connection and the terms it was picked under', () => {
  const account = picked('pi', 'managed')
  const terms = { connectionId: 'managed', revision: 1, version: 'v1' }

  assert.equal(offerStands(account, summary), true)
  assert.equal(offerStands(account, summary, terms), true)
  assert.equal(offerStands(account, summary, { ...terms, revision: 2 }), false)
  assert.equal(offerStands(account, summary, { ...terms, version: 'v2' }), false)
  assert.equal(offerStands(picked('pi', 'other'), summary), false)
  assert.equal(offerStands(account), false)
})

test('the plan covers its own computer and the run of this session', () => {
  assert.equal(usesCloud(picked('codex')), false)
  assert.equal(usesCloud(picked('codex', undefined, { local: { box: {} } })), true)
  assert.equal(runsOnPlanComputer(picked('pi'), summary), true)
  assert.equal(runsOnPlanComputer(picked('codex'), summary), false)
  assert.equal(runsOnPlanComputer(composerAccount({})), false)
  assert.equal(runsHere(picked('pi'), summary), true)
  assert.equal(runsHere(composerAccount({})), false)
})

test('a confirmation holds only for the request it was given for', () => {
  const pending = {
    connectionId: 'managed',
    revision: 1,
    version: 'v1',
    context: 'draft',
    message: 'hello',
    accepted: true,
  }

  assert.equal(confirmedFor(pending, 'draft', summary), true)
  assert.equal(confirmedFor({ ...pending, accepted: false }, 'draft', summary), false)
  assert.equal(confirmedFor(pending, 'another', summary), false)
  assert.equal(confirmedFor({ ...pending, revision: 2 }, 'draft', summary), false)
  assert.equal(confirmedFor(pending, 'draft', { ...summary, offer: null }), false)
})
