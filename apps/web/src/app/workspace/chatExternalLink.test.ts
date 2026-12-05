import assert from 'node:assert/strict'
import test from 'node:test'

import { resolveChatExternalLink } from './chatExternalLink.ts'
import { WEB_BASE_URL } from '../../lib/webBaseUrl.ts'

const noLookup = {
  getLinearIssue: async () => {
    throw new Error('unexpected lookup')
  },
  listLinearTeams: async () => {
    throw new Error('unexpected lookup')
  },
}
const github = '/teams/t/repository/installations/7/repos/ngertiin/ngertiin'
const linear = '/teams/t/linear/workspaces/b'

test('native pages and retired provider routes retain the app link without a provider lookup', async () => {
  for (const path of [
    '/teams/t/agent/s',
    `${github}/pull-requests/42`,
    `${github}/workflows`,
    `${linear}/issues/EX-7`,
    `${linear}/teams/team1`,
  ]) {
    assert.equal(await resolveChatExternalLink(path, noLookup), `${WEB_BASE_URL}${path}`)
    assert.equal(await resolveChatExternalLink(`${WEB_BASE_URL}${path}`, noLookup), `${WEB_BASE_URL}${path}`)
  }
})

test('external origins stay intact even with an app-looking pathname', async () => {
  const url = `https://example.com${github}/pull-requests/42`

  assert.equal(await resolveChatExternalLink(url, noLookup), url)
})
