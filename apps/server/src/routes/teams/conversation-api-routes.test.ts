import { expect, test } from 'bun:test'
import { conversationTeamApiRoute, dashboardPanelTeamApiRoute } from './conversation-api-routes'

test('keeps the conversation-scoped product API and denies retired integrations', () => {
  for (const [method, path] of [
    ['GET', '/members'],
    ['GET', '/personal-credentials/gmail/token'],
    ['POST', '/composio/execute'],
    ['GET', '/connectors'],
    ['POST', '/agent-triggers'],
    ['GET', '/knowledge'],
    ['GET', '/instructions'],
  ] as const) expect(conversationTeamApiRoute(method, path)).toBe('canonical')
  for (const path of [
    '/aws-accounts/1/credentials', '/gcp-projects/1/credentials',
    '/github-installations/1', '/discord', '/database-connections/1',
    '/dashboards', '/cost-dashboards', '/architecture-diagrams', '/designs',
    '/monitoring/overview', '/members/1/role',
  ]) {
    for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
      expect(conversationTeamApiRoute(method, path)).toBeNull()
      expect(dashboardPanelTeamApiRoute(method, path)).toBeNull()
    }
  }
  expect(conversationTeamApiRoute('POST', '/members')).toBeNull()
})
