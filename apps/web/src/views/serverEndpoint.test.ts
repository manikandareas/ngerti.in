import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { formatServerHost, normalizeServerEndpoint } from './serverEndpoint.ts'

describe('normalizeServerEndpoint', () => {
  it('defaults bare public hostnames to https and strips trailing paths', () => {
    assert.equal(normalizeServerEndpoint('demo.ngerti.in'), 'https://demo.ngerti.in')
    assert.equal(normalizeServerEndpoint('demo.ngerti.in:8443'), 'https://demo.ngerti.in:8443')
    assert.equal(normalizeServerEndpoint('  demo.ngerti.in/teams  '), 'https://demo.ngerti.in')
    assert.equal(normalizeServerEndpoint('https://app.ngerti.in/'), 'https://app.ngerti.in')
  })

  it('defaults bare loopback addresses to http for local development', () => {
    assert.equal(normalizeServerEndpoint('127.0.0.1:8332'), 'http://127.0.0.1:8332')
    assert.equal(normalizeServerEndpoint('localhost:3000'), 'http://localhost:3000')
    assert.equal(normalizeServerEndpoint('http://127.0.0.1:8332/'), 'http://127.0.0.1:8332')
  })

  it('rejects empty values, unsupported schemes, whitespace, and embedded credentials', () => {
    const ftpUrl = ['ftp', '//demo.ngerti.in'].join(':')

    assert.equal(normalizeServerEndpoint(''), null)
    assert.equal(normalizeServerEndpoint('   '), null)
    assert.equal(normalizeServerEndpoint(ftpUrl), null)
    assert.equal(normalizeServerEndpoint('mailto:ops@ngerti.in'), null)
    assert.equal(normalizeServerEndpoint('https://user:pass@demo.ngerti.in'), null)
    assert.equal(normalizeServerEndpoint('not a url'), null)
  })
})

describe('formatServerHost', () => {
  it('extracts host safely and falls back on malformed values', () => {
    assert.equal(formatServerHost('https://demo.ngerti.in'), 'demo.ngerti.in')
    assert.equal(formatServerHost('http://127.0.0.1:8332'), '127.0.0.1:8332')
    assert.equal(formatServerHost('invalid-origin'), 'invalid-origin')
  })
})
