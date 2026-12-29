import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AGENT_SUBPAGE_SEGMENTS, emptyNavigation, navigationFromAppPath, pageLocationForNavigation, teamIdFromAppPath } from './appRoutes.ts'
import type { NavigationSnapshot } from './appRoutes.ts'

const T = 'team1'

test('retained workspace routes round-trip', () => {
  const scope = { kind: 'team' as const, teamId: T }
  const cases = [
    emptyNavigation(scope, 'team.chats'),
    emptyNavigation(scope, 'team.agents'),
    emptyNavigation(scope, 'team.new-tab'),
    emptyNavigation(scope, 'team.agent'),
    emptyNavigation(scope, 'team.agent', { agentSessionId: 'sess-1', agentArtifact: { artifactId: 'artifact-1', version: 2 } }),
    emptyNavigation(scope, 'team.agent-memories'),
    emptyNavigation(scope, 'team.agent-skills', { filter: 'custom-skill' }),
    emptyNavigation(scope, 'team.archived-chats'),
    emptyNavigation(scope, 'team.inbox'),
    emptyNavigation(scope, 'team.board'),
    emptyNavigation(scope, 'team.board', { filter: 'board-1' }),
    emptyNavigation(scope, 'team.board', { filter: 'board-1/card-2' }),
    emptyNavigation(scope, 'team.audit'),
    emptyNavigation(scope, 'team.browser', { browserUrl: 'https://example.com/?x=1#section' }),
    emptyNavigation(scope, 'team.files', { filter: '/workspace/Report.md', fileSource: { sessionId: 'sess-1', messageId: 'reply:1' } }),
    emptyNavigation(scope, 'team.artifact', { filter: 'report' }),
    emptyNavigation(scope, 'team.integrations'),
  ]

  for (const nav of cases) {
    const href = pageLocationForNavigation(nav).href
    const restored = navigationFromAppPath(href)

    assert.ok(restored, href)
    assert.equal(pageLocationForNavigation(restored).href, href)
  }
})

test('retired pages land on supported surfaces', () => {
  const expected = { home: 'team.chats', plans: 'team.inbox', 'plans/42': 'team.inbox', terminal: 'team.new-tab', 'terminal/runtime': 'team.new-tab', architecture: 'team.new-tab', designs: 'team.new-tab', dashboards: 'team.new-tab', monitoring: 'team.new-tab', repository: 'team.new-tab', 'infra/aws/123': 'team.new-tab', 'k8s/aws/123': 'team.new-tab', 'connectors/github/42': 'team.integrations' }

  for (const [path, key] of Object.entries(expected)) assert.equal(navigationFromAppPath(`/teams/${T}/${path}`)?.active, key, path)
})
test('legacy /chats paths resolve to the Agent page', () => {
  const list = navigationFromAppPath(`/teams/${T}/chats`)

  assert.equal(list?.active, 'team.agent')
  assert.equal(list?.agentSessionId, null)

  const reading = navigationFromAppPath(`/teams/${T}/chats/sess-1`)

  assert.equal(reading?.active, 'team.agent')
  assert.equal(reading?.agentSessionId, 'sess-1')
  assert.equal(pageLocationForNavigation(reading!).href, `/teams/${T}/agent/sess-1`)
})

test('a desktop route opens only a Box; a bare display or no target opens Agents', () => {
  for (const path of [
    `/teams/${T}/desktop`,
    `/teams/${T}/desktop?url=https%3A%2F%2Fbox.example%2Fs`,
    // A display names no session: it would open whichever chat is on screen.
    `/teams/${T}/desktop/3`,
  ])
    assert.equal(navigationFromAppPath(path)?.active, 'team.agents')
  assert.equal(navigationFromAppPath(`/teams/${T}/desktop/box-1`)?.filter, 'box-1')
})

test('non-app paths return null', () => {
  assert.equal(navigationFromAppPath('/login'), null)
  assert.equal(navigationFromAppPath('https://example.invalid/teams/x'), null)
  assert.equal(navigationFromAppPath('not a url //'), null)
  // Malformed percent-encoding survives URL parsing; must not throw URIError.
  assert.equal(navigationFromAppPath('/teams/%E0%A4%A/plans'), null)
  assert.equal(teamIdFromAppPath('/teams/%E0%A4%A'), null)
})

// The mention parser in `atlasLinkMention` sees a link before this route table
// does, and it reads /teams/T/agent/<seg> as an agent session unless <seg> is
// in AGENT_SUBPAGE_SEGMENTS. So every /agent/<page> the producer can emit must
// be listed there, or that page's deep links silently land on the Agent page
// (which is exactly what happened to Skills).

test('every /agent/<page> route is declared as a subpage, not a session id', () => {
  const scope: NavigationSnapshot['scope'] = { kind: 'team', teamId: T }
  const agentSubpageKeys = ['team.agent-memories', 'team.agent-skills', 'team.archived-chats']

  for (const key of agentSubpageKeys) {
    const href = pageLocationForNavigation(emptyNavigation(scope, key)).href
    const segs = href.split('?')[0].split('/').filter(Boolean)

    assert.equal(segs[2], 'agent', `${key} → ${href}`)
    assert.ok(segs[3], `${key} → ${href} has no page segment`)
    assert.ok(
      AGENT_SUBPAGE_SEGMENTS.has(segs[3]),
      `${key} produces /agent/${segs[3]} but "${segs[3]}" is missing from AGENT_SUBPAGE_SEGMENTS`,
    )
    // And it must still parse back to the page, not to a session.
    const parsed = navigationFromAppPath(href)

    assert.equal(parsed?.active, key)
    assert.equal(parsed?.agentSessionId, null)
  }

  // A real session id must NOT be treated as a page.
  assert.ok(!AGENT_SUBPAGE_SEGMENTS.has('6a6198d06a7585a89e02775d'))
})

test('an artifact link opens its conversation with the artifact and version, ignoring junk', () => {
  const link = navigationFromAppPath(`/teams/${T}/agent/sess-1?artifact=spend-page&version=3`)

  assert.equal(link?.active, 'team.agent')
  assert.equal(link?.agentSessionId, 'sess-1')
  assert.deepEqual(link?.agentArtifact, { artifactId: 'spend-page', version: 3 })
  assert.deepEqual(
    navigationFromAppPath(`/teams/${T}/agent/sess-1?artifact=spend-page&version=0`)?.agentArtifact,
    { artifactId: 'spend-page' },
  )
  assert.equal(
    navigationFromAppPath(`/teams/${T}/agent/sess-1?artifact=../../x`)?.agentArtifact,
    undefined,
  )
})
