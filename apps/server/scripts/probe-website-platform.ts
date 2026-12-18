import assert from 'node:assert/strict'
import { join } from 'node:path'

export function verifyNativeFields(home: string) {
  const output = join(home, 'prompt-probe')
  const env = { HOME: process.env.HOME, PATH: process.env.PATH, TMPDIR: home }
  const build = Bun.spawnSync(
    [
      'clang',
      '-Wall',
      '-Wextra',
      '-Werror',
      '-fobjc-arc',
      '-framework',
      'AppKit',
      '-framework',
      'Carbon',
      '-framework',
      'Security',
      '-framework',
      'LocalAuthentication',
      join(import.meta.dir, '../../desktop/src-tauri/tests/website-prompt.m'),
      '-o',
      output,
    ],
    { env, stderr: 'inherit' },
  )

  assert.equal(build.exitCode, 0)
  const probe = Bun.spawnSync([output], { env, stdout: 'inherit', stderr: 'inherit' })

  assert.equal(probe.exitCode, 0)
}

// This private trust root exists only in the disposable test directory.
export function generateCertificate(key: string, pem: string) {
  const tls = Bun.spawnSync([
    'openssl',
    'req',
    '-new',
    '-x509',
    '-nodes',
    '-newkey',
    'rsa:2048',
    '-subj',
    '/CN=127.0.0.1',
    '-addext',
    'subjectAltName=IP:127.0.0.1',
    '-addext',
    'basicConstraints=critical,CA:FALSE',
    '-days',
    '1',
    '-keyout',
    key,
    '-out',
    pem,
  ])

  assert.equal(tls.exitCode, 0)
}
