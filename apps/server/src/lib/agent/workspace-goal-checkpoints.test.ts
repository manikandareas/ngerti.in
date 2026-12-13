import { expect, test } from 'bun:test'

import { checkpointEvidenceIds, currentGoalEvidence, retainGoalEvidence } from './workspace-goal-checkpoints'
import type { EvidenceScope } from './workspace-goal-evidence'

const first: EvidenceScope = {
  teamId: 'team',
  sessionId: 'coordinator',
  actorId: 'owner',
  startedAt: new Date('2026-01-01T00:00:00Z'),
  evidenceIds: ['first'],
}
const second = {
  ...first,
  startedAt: new Date('2026-01-01T01:00:00Z'),
  evidenceIds: ['first', 'second', 'peer', 'unverified'],
}
const peer = {
  ...second,
  sessionId: 'peer-session',
  actorId: 'member',
  producerStreamId: 'peer-turn',
  evidenceIds: ['peer'],
}

test('successful Goal continuations retain evidence with the original source scope', () => {
  const checkpoints = retainGoalEvidence([], first, new Set(['first']), false)
  const current = currentGoalEvidence(second, checkpoints, [peer])

  expect(current.evidenceIds).toEqual(['second', 'unverified'])
  const next = retainGoalEvidence(checkpoints, current, new Set(['second', 'peer']), false)

  expect(next).toEqual([first, { ...second, evidenceIds: ['second'] }])
  expect(checkpointEvidenceIds(next)).toEqual(['first', 'second'])
  expect(retainGoalEvidence(next, current, new Set(['second']), false)).toEqual(next)
})

test('a final recheck prunes expired results without losing other source scopes', () => {
  const checkpoints = [first, { ...second, evidenceIds: ['second'] }]
  const final = { ...second, startedAt: new Date('2026-01-01T02:00:00Z'), evidenceIds: [] }

  expect(retainGoalEvidence(checkpoints, final, new Set(), false)).toEqual(checkpoints)
  expect(retainGoalEvidence(checkpoints, final, new Set(['first', 'second']), true)).toEqual(checkpoints)
  expect(retainGoalEvidence(checkpoints, final, new Set(['second']), true)).toEqual([checkpoints[1]!])
  expect(retainGoalEvidence(checkpoints, final, new Set(), true)).toEqual([])
})
