import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { dashboardPanelSessionId, mintDashboardPanelToken } from '@/lib/dashboards/panel-principal'
import { agentSessions } from '@/routes/agent-sessions'

const teamId = new ObjectId().toHexString()
const panelId = new ObjectId().toHexString()
const token = mintDashboardPanelToken({
  userId: new ObjectId().toHexString(),
  teamId,
  panelId,
  ttlSec: 60,
})
const mount = `/${dashboardPanelSessionId(panelId)}/teams/${teamId}`

async function status(path: string, method = 'GET'): Promise<number> {
  const response = await agentSessions.request(path, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  })

  return response.status
}

describe('retired dashboard panel token on the agent-session mount', () => {
  test('is not accepted on active MCP servers, credentials or retired routes', async () => {
    expect(await status(`${mount}/mcp`, 'POST')).toBe(401)
    expect(await status(`${mount}/mcp-tools`, 'POST')).toBe(401)
    expect(await status(`${mount}/plans`)).toBe(401)
    expect(await status(`${mount}/selected-credentials`)).toBe(401)
    expect(await status(`${mount}/tailscale-clients/c-1/tailnet-sessions`, 'POST')).toBe(401)
  })

  test('is rejected for its own panel and for other panels or teams', async () => {
    const otherPanel = dashboardPanelSessionId(new ObjectId().toHexString())

    expect(await status(`/${dashboardPanelSessionId(panelId)}`)).toBe(401)
    expect(await status(`/${otherPanel}/teams/${teamId}/selected-credentials`)).toBe(401)
    expect(
      await status(
        `/${dashboardPanelSessionId(panelId)}/teams/${new ObjectId().toHexString()}/selected-credentials`,
      ),
    ).toBe(401)
  })
})
