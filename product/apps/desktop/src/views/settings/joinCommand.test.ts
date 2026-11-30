import assert from 'node:assert/strict'
import { test } from 'node:test'

import { joinCommand } from './joinCommand.ts'

test('the command to run on the machine, naming only a non-default API', () => {
  const join = { token: 'tok', expiresAt: '', apiUrl: 'http://127.0.0.1:8332' }

  assert.equal(joinCommand(join), 'curl -fsSL http://127.0.0.1:8331/install | sh -s -- --join tok')
  assert.match(joinCommand({ ...join, apiUrl: 'https://api.dev' }), / --api-url https:\/\/api.dev$/)
})
