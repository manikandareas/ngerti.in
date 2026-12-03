import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ensurePinnedRustTarget } from './prepare.mjs'

test('staging does not contact rustup install when the pinned target is installed', () => {
  const calls = []
  ensurePinnedRustTarget('aarch64-apple-darwin', (_command, args) => {
    calls.push(args)
    return 'aarch64-apple-darwin\nx86_64-apple-darwin\n'
  })
  assert.deepEqual(calls, [['target', 'list', '--installed', '--toolchain', '1.99.0']])
})

test('staging still installs an absent pinned toolchain or target', () => {
  for (const missing of [false, true]) {
    const calls = []
    ensurePinnedRustTarget('aarch64-apple-darwin', (_command, args) => {
      calls.push(args)
      if (args[0] === 'target' && missing) throw Error('toolchain not installed')
      return 'x86_64-apple-darwin\n'
    })
    assert.deepEqual(calls[1], [
      'toolchain',
      'install',
      '1.99.0',
      '--profile',
      'minimal',
      '--target',
      'aarch64-apple-darwin',
    ])
  }
})
