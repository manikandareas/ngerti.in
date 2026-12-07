import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  agentName,
  agentTier,
  defaultAgent,
  groupAgentsByTier,
  isThisComputer,
  listedAgents,
  newChatAgent,
  unavailable,
  usable,
} from './agentName.ts'

const me = { userId: 'u1', deviceId: 'mac' }
const here = {
  id: 'local_u1_mac',
  label: 'MacBook · Claude Code',
  local: { ownerUserId: 'u1', deviceId: 'mac', deviceLabel: 'MacBook', signedIn: true },
}
const hereCodex = { ...here, id: 'local_u1_mac_codex', label: 'MacBook · Codex' }
const studio = {
  id: 'local_u1_studio',
  label: 'Studio · Claude Code',
  local: { ownerUserId: 'u1', deviceId: 'studio', deviceLabel: 'Studio', signedIn: true },
}
const managed = { id: 'rt-1', label: 'Team Claude' }
const external = { id: 'rt-2', label: 'Self-hosted' }

test('this computer is Local, other computers are Remote, VPS/team agents are Cloud', () => {
  assert.equal(agentTier(here, me), 'local')
  assert.equal(agentTier(studio, me), 'remote')
  assert.equal(agentTier(managed, me), 'cloud')
  assert.equal(agentTier(here, null), 'remote')
  // Uses structured ref metadata returned by the runtime catalog, never string-ID regexes.
  assert.equal(
    agentTier(
      {
        id: '11111111-1111-4111-8111-111111111111',
        label: 'MacBook · Codex',
        ref: { kind: 'local_device', ownerId: 'u1', deviceId: 'mac' },
      },
      me,
    ),
    'local',
  )
  assert.equal(
    agentTier(
      {
        id: '22222222-2222-4222-8222-222222222222',
        label: 'Team VPS · Codex',
        ref: { kind: 'vps_org', ownerId: 'u1', deviceId: 'vps-1' },
      },
      me,
    ),
    'cloud',
  )
})

test('every agent goes by its own label', () => {
  assert.equal(agentName(here, me), 'MacBook · Claude Code')
  assert.equal(agentName(studio, me), 'Studio · Claude Code')
  assert.equal(agentName(managed, me), 'Team Claude')
  assert.equal(
    agentName({ id: 'local_u1_studio_codex', label: 'Studio · Codex' }, me),
    'Studio · Codex',
  )
})

test('the picker lists every agent in one untitled group', () => {
  const groups = groupAgentsByTier([managed, studio, here, external, hereCodex], me)

  assert.deepEqual(
    groups.map((group) => [group.title, group.agents.map((agent) => agent.id)]),
    [['', ['rt-1', 'local_u1_studio', 'local_u1_mac', 'rt-2', 'local_u1_mac_codex']]],
  )
  assert.deepEqual(groupAgentsByTier([], me), [])
})

test('a new standalone conversation defaults to an available VPS runtime over a laptop, quota breaking ties', () => {
  const vps = { ...managed, kind: 'external' as const, status: 'active' as const }
  const local = { ...here, kind: 'local' as const, status: 'active' as const }
  const remote = { ...studio, kind: 'local' as const, status: 'active' as const }
  const used = new Map([
    ['rt-1', 80],
    ['local_u1_mac', 40],
  ])

  // Always-on VPS runtime comes before a sleeping laptop.
  assert.equal(defaultAgent([local, remote, vps], me)?.id, 'rt-1')
  assert.equal(
    defaultAgent([local, remote, vps], me, (agent) => used.get(agent.id))?.id,
    'rt-1',
  )
  // Without a VPS runtime, this computer comes before other computers.
  assert.equal(defaultAgent([remote, local], me)?.id, 'local_u1_mac')
  // Among equally ranked VPS runtimes, the one with the most quota left wins.
  const vps2 = { id: 'rt-2', label: 'VPS 2', kind: 'external' as const, status: 'active' as const }

  assert.equal(
    defaultAgent([vps, vps2], me, (agent) => (agent.id === 'rt-1' ? 80 : 20))?.id,
    'rt-2',
  )
  assert.equal(
    defaultAgent([{ ...local, local: { ...local.local, signedIn: false } }], me),
    undefined,
  )
  assert.equal(defaultAgent([{ ...vps, status: 'disabled' as const }], me), undefined)
})

test('one rule decides what the picker lists and what a new conversation starts on', () => {
  const ready = { id: 'a', label: 'Ready', status: 'active' as const }
  const starting = { ...ready, id: 'b', notReady: true }
  const disabled = { ...ready, id: 'c', status: 'disabled' as const }
  const signedIn = { ...here, status: 'active' as const }
  const signedOut = { ...signedIn, id: 'd', local: { ...here.local, signedIn: false } }

  // Signed out is listed, greyed out; disabled and not-ready are not listed at all.
  assert.deepEqual(listedAgents([ready, starting, disabled, signedIn, signedOut]), [
    ready,
    signedIn,
    signedOut,
  ])
  assert.deepEqual(listedAgents([starting, disabled]), [])
  assert.equal(unavailable(signedOut), 'Signed out')
  assert.equal(usable(signedOut), false)
  // A not-ready agent is never the default, however much quota it has left.
  assert.equal(defaultAgent([starting, ready], me, (agent) => (agent.id === 'b' ? 0 : 90))?.id, 'a')
  assert.equal(usable(starting), false)
})

test('an offline computer is never the default, though its unread quota looks emptiest', () => {
  // A fresh sign-in leaves the old device record of the same computer listed, offline.
  const offline = {
    ...here,
    id: 'local_u1_old',
    status: 'active' as const,
    local: { ...here.local, deviceId: 'old', online: false },
  }
  const online = { ...here, status: 'active' as const, local: { ...here.local, online: true } }

  assert.equal(usable(offline), false)
  assert.equal(unavailable(offline), 'Offline')
  // Listed, so the picker can show it greyed out.
  assert.deepEqual(listedAgents([offline]), [offline])
  assert.equal(
    defaultAgent([offline, online], me, (agent) => (agent.id === online.id ? 40 : undefined))?.id,
    online.id,
  )
})

test('new chats pick: last used, then VPS runtime, then this computer, then other computers', () => {
  const claude = { ...here, kind: 'local' as const, provider: 'claude-code', status: 'active' as const }
  const codex = { ...hereCodex, kind: 'local' as const, provider: 'codex', status: 'active' as const }
  const remote = { ...studio, kind: 'local' as const, provider: 'claude-code', status: 'active' as const }
  const cloud = { ...managed, kind: 'external' as const, provider: 'claude-code', status: 'active' as const }
  const all = [cloud, remote, codex, claude]

  assert.equal(newChatAgent(all, 'local_u1_mac', me)?.id, 'local_u1_mac')
  assert.equal(newChatAgent(all, undefined, me)?.id, 'rt-1')
  assert.equal(newChatAgent([remote, codex], undefined, me)?.id, 'local_u1_mac_codex')
  assert.equal(newChatAgent([cloud, remote], undefined, me)?.id, 'rt-1')
  // The last pick stands only while it can run: offline, disabled or gone, it is passed over.
  const disabled = { ...cloud, id: 'rt-9', status: 'disabled' as const }
  const offline = { ...remote, local: { ...remote.local, online: false } }

  assert.equal(newChatAgent([disabled, remote, claude], 'rt-9', me)?.id, 'local_u1_mac')
  assert.equal(newChatAgent([offline, cloud], 'local_u1_studio', me)?.id, 'rt-1')
  assert.equal(newChatAgent(all, 'deleted-id', me)?.id, 'rt-1')
  assert.equal(newChatAgent([], 'rt-1', me), undefined)
})

test('the agent connected from the home composer is picked as soon as it lists', () => {
  // Before setup: nothing to run. Setup signs in Claude Code here, and this
  // computer's agent lists (first as the desktop's own pending entry).
  const connected = { ...here, provider: 'claude-code', status: 'active' as const, starting: true }
  const signedOut = { ...connected, local: { ...here.local, signedIn: false } }

  assert.equal(newChatAgent([], undefined, me), undefined)
  assert.equal(newChatAgent([signedOut], undefined, me), undefined)
  assert.equal(newChatAgent([connected], undefined, me)?.id, 'local_u1_mac')
})

test('one machine signed in with two accounts is this computer only for the account signed in here', () => {
  const here = { userId: 'me', deviceId: 'mac' }

  assert.equal(isThisComputer(here, { userId: 'me', deviceId: 'mac' }), true)
  assert.equal(isThisComputer(here, { userId: 'my-other-account', deviceId: 'mac' }), false)
  assert.equal(isThisComputer(here, { userId: 'me', deviceId: 'studio' }), false)
  assert.equal(isThisComputer(here, { deviceId: 'mac' }), false)
  assert.equal(isThisComputer(null, { userId: 'me', deviceId: 'mac' }), false)
})
