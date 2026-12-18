import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withRenamedPage } from '../../app/workspacePersistence.ts'
import { emptyNavigation } from '../../lib/appRoutes.ts'

import {
  canonicalSection,
  libraryGroup,
  isSettingsSectionVisible,
  settingsLinkTarget,
  settingsNavGroups,
  settingsSectionForPage,
} from './settingsNav.ts'
import { searchSettingsNavGroups } from './settingsSearch.ts'

const admin = { hasTeam: true, isAdmin: true }
const member = { hasTeam: true, isAdmin: false }
const keysOf = (audience: { hasTeam: boolean; isAdmin: boolean }) =>
  new Set(settingsNavGroups(audience).flatMap((group) => group.items.map((item) => item.key)))

const team = { kind: 'team', teamId: 'aaaaaaaaaaaaaaaaaaaaaaaa' } as const

test('Computers opens in Settings and Skills and Memories open in Library', () => {
  const keys = keysOf(admin)

  for (const [page, section] of [
    ['team.agents', 'workspace.computers'],
    ['team.agent-skills', 'workspace.skills'],
    ['team.agent-memories', 'workspace.memories'],
  ]) {
    assert.equal(settingsSectionForPage(page), section)
    assert.equal(keys.has(section), page === 'team.agents')
    assert.equal(
      libraryGroup.items.some((item) => item.key === section),
      page !== 'team.agents',
    )
  }
  assert.equal(settingsSectionForPage('team.inbox'), undefined)
})

test('a tab saved on a page that moved into Settings reopens as Inbox', () => {
  assert.equal(withRenamedPage(emptyNavigation(team, 'team.triggers')).active, 'team.inbox')
  assert.equal(withRenamedPage(emptyNavigation(team, 'team.plans')).active, 'team.inbox')
})

test("a Settings link opens the link's team, not the one on screen", () => {
  const teamB = 'bbbbbbbbbbbbbbbbbbbbbbbb'
  const link = emptyNavigation({ kind: 'team', teamId: teamB }, 'team.agent-skills', {
    filter: 'deploy',
  })

  assert.deepEqual(settingsLinkTarget(link, [team.teamId, teamB]), {
    section: 'workspace.skills',
    filter: 'deploy',
    teamId: teamB,
  })
  // A team the viewer is not in opens nothing rather than the current team's Settings.
  assert.equal(settingsLinkTarget(link, [team.teamId]), null)
  assert.equal(settingsLinkTarget(emptyNavigation(team, 'team.plans'), [team.teamId]), undefined)
})

test('Triggers are managed in conversations, not Team Settings', () => {
  assert.equal(settingsSectionForPage('team.triggers'), undefined)
  assert.equal(settingsSectionForPage('team.schedule'), undefined)
  assert.ok(!keysOf(admin).has('workspace.triggers'))
})

test('Settings has unified Computers and AI Providers pages without fragmented Local exec / Local runtime tabs', () => {
  const keys = keysOf(admin)

  assert.ok(keys.has('workspace.computers'))
  assert.ok(keys.has('workspace.usage'))
  assert.ok(keysOf(member).has('workspace.usage'))
  assert.ok(keys.has('workspace.providers'))
  assert.ok(!keys.has('device.localExec'))
  assert.ok(!keys.has('device.localRuntime'))
})

test('personal and team settings share one sidebar', () => {
  const keys = keysOf(admin)

  for (const key of [
    'account.profile',
    'account.security',
    'account.credentials',
    'device.appearance',
    'workspace.general',
    'workspace.archived',
  ])
    assert.ok(keys.has(key), key)
  assert.equal(keys.size, 11)
  assert.equal(keysOf(member).size, 10)
  assert.equal(keysOf({ hasTeam: false, isAdmin: false }).size, 4)
  assert.ok(!keys.has('workspace.billing'))
})

test('members are not offered admin-only pages; without a team only personal pages show', () => {
  const keys = keysOf(member)

  assert.ok(keys.has('workspace.members'))
  assert.ok(keys.has('workspace.archived'))
  assert.ok(!keys.has('workspace.providers'))
  assert.ok(!keys.has('workspace.audit'))
  assert.ok(!keysOf({ hasTeam: false, isAdmin: false }).has('workspace.general'))
})

test('merged pages keep their old keys working', () => {
  const groups = settingsNavGroups(admin)

  assert.equal(canonicalSection('account.mfa'), 'account.security')
  assert.equal(canonicalSection('account.devices'), 'account.security')
  assert.equal(canonicalSection('workspace.billing'), 'workspace.computers')
  assert.ok(isSettingsSectionVisible(groups, 'workspace.billing'))
  assert.ok(!isSettingsSectionVisible(settingsNavGroups(member), 'workspace.audit'))
})

test('search finds individual settings rows, not only page names', () => {
  const hits = searchSettingsNavGroups(settingsNavGroups(admin), 'two-factor')
  const security = hits.flatMap((group) => group.items).find((i) => i.key === 'account.security')

  assert.deepEqual(security?.matchedRows, ['Two-factor authentication'])
  assert.equal(searchSettingsNavGroups(settingsNavGroups(admin), 'zzzz').length, 0)
})

test('Settings search distinguishes Marketplace connections from private website logins', () => {
  for (const audience of [member, admin]) {
    const groups = settingsNavGroups(audience)
    const matches = (query: string) =>
      searchSettingsNavGroups(groups, query).flatMap((group) => group.items.map((item) => item.key))

    assert.deepEqual(matches('GitHub'), ['marketplace'])
    assert.deepEqual(matches('Personal credentials'), ['marketplace'])
    assert.deepEqual(matches('Website logins'), ['account.credentials'])
    assert.ok(!keysOf(audience).has('account.personalCredentials'))
  }
})
