import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyLint } from './release-lint.mjs'

test('only explicit style/structure and development-only prototypes are deferred', () => {
  const cwd = '/repo/apps/web'
  const error = (ruleId, fatal = false) => ({ severity: 2, ruleId, fatal, message: 'fixture', line: 1 })
  const diagnostics = [
    { filePath: cwd + '/src/app.ts', messages: [error('max-lines'), error('@typescript-eslint/no-floating-promises'), error('react-hooks/rules-of-hooks'), error('unknown-rule')] },
    { filePath: cwd + '/src/gallery-example/demo.ts', messages: [error('no-return-assign'), error(null, true)] },
  ]
  const report = classifyLint('web', diagnostics, cwd)

  assert.deepEqual(report.debt.map((item) => item.rule), ['max-lines', 'no-return-assign'])
  assert.deepEqual(report.blocking.map((item) => item.rule), ['@typescript-eslint/no-floating-promises', 'react-hooks/rules-of-hooks', 'unknown-rule', 'fatal'])
})

test('audited false-positive counts cannot grow silently', () => {
  const cwd = '/repo/apps/server'
  const result = classifyLint('server', [{
    filePath: cwd + '/src/lib/agent/projects/contracts.ts',
    messages: Array.from({ length: 5 }, () => ({
      severity: 2, ruleId: 'no-control-regex', message: 'deliberate control-character validation',
    })),
  }], cwd)

  assert.equal(result.audited.length, 4)
  assert.equal(result.blocking.length, 1)
})
