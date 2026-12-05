import assert from 'node:assert/strict'
import { test } from 'node:test'

import { joinCommand } from './joinCommand.ts'

test('the command installs from the selected server and explicitly names that API', () => {
  const join = { token: 'tok', expiresAt: '', apiUrl: 'http://127.0.0.1:8332' }

  assert.equal(joinCommand(join), 'curl -fsSL http://127.0.0.1:8332/cli/install | sh -s -- --join tok --api-url http://127.0.0.1:8332')
  assert.equal(joinCommand({ ...join, apiUrl: null }), 'Configure a server URL before joining a computer.')
  assert.match(joinCommand({ ...join, apiUrl: 'https://api.dev' }), / --api-url https:\/\/api.dev$/)
})
