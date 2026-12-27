import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { gitBash, shellGuardEnv, writeZshenv } from './shell-guard.ts'

test(
  'bash and zsh read the current conversation token, not the spawn-time one',
  { skip: process.platform === 'win32' },
  () => {
    const root = mkdtempSync(path.join(tmpdir(), 'ngertiin-guard-'))
    const credentials = path.join(root, 'credentials')
    const launch = { bundle: { root }, openabHome: path.join(root, 'openab-home') }
    const print = 'printf %s "$NGERTIIN_TOKEN"'

    try {
      mkdirSync(credentials)
      copyFileSync(
        path.join(import.meta.dirname, '../../../../runtime/image/runtime-guard.sh'),
        path.join(root, 'runtime-guard.sh'),
      )
      writeZshenv(launch)
      const zsh = ['/bin/zsh', '/usr/bin/zsh'].find((file) => existsSync(file))
      const shells: Record<string, [string, ...string[]]> = {
        bash: ['/bin/bash', '-c', print],
        ...(zsh ? { zsh: [zsh, '-c', print], 'zsh login': [zsh, '-lc', print] } : {}),
      }
      const token = ([command, ...args]: [string, ...string[]]) =>
        spawnSync(command, args, {
          env: {
            PATH: process.env.PATH,
            ...shellGuardEnv(launch),
            OPENAB_CREDENTIALS_DIR: credentials,
            NGERTIIN_TOKEN: 'spawn',
          },
          encoding: 'utf8',
          // A pipe is a socket here, as Claude Code's shell gets.
          stdio: 'pipe',
        }).stdout

      for (const [name, shell] of Object.entries(shells)) {
        writeFileSync(path.join(credentials, 'NGERTIIN_TOKEN'), `${name} 1`)
        assert.equal(token(shell), `${name} 1`)
        writeFileSync(path.join(credentials, 'NGERTIIN_TOKEN'), `${name} 2`)
        assert.equal(token(shell), `${name} 2`)
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test(
  'Git for Windows refreshes and revokes scoped credentials without starting WSL',
  { skip: process.platform !== 'win32' },
  () => {
    const bash = gitBash()
    assert.ok(bash, 'Install Git for Windows to run this check')
    const dir = mkdtempSync(path.join(tmpdir(), 'Guard with spaces '))
    try {
      const root = path.join(import.meta.dirname, '../../../../runtime/image')
      const guard = shellGuardEnv({ bundle: { root }, openabHome: dir })
      for (const current of ['first', 'rotated', '']) {
        const file = path.join(dir, 'NGERTIIN_TOKEN')
        if (current) writeFileSync(file, current)
        else rmSync(file)
        const result: { status: number | null } = spawnSync(
          bash,
          [
            '--noprofile',
            '--norc',
            '-c',
            'test "$NGERTIIN_TOKEN" = "$EXPECTED" && test -z "$OPENAI_API_KEY"',
          ],
          {
            env: {
              ...guard,
              PATH: process.env.PATH,
              SystemRoot: process.env.SystemRoot,
              OPENAB_CREDENTIALS_DIR: dir,
              EXPECTED: current,
              NGERTIIN_TOKEN: 'superseded',
              OPENAI_API_KEY: 'fixture',
            },
            stdio: 'ignore',
            timeout: 5000,
          },
        )
        assert.equal(result.status, 0)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
