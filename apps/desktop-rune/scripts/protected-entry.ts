// Displays two brief, synthetic AppKit alerts. Both cancel automatically.
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

if (process.platform !== 'darwin') throw Error('The protected AppKit prompt requires macOS.')
const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-modal-'))
try {
  const binary = join(root, 'protected-entry')
  const frameworks = ['AppKit', 'Carbon', 'Security', 'LocalAuthentication']
  const build = Bun.spawnSync(
    [
      'clang',
      '-Wall',
      '-Wextra',
      '-Werror',
      '-fobjc-arc',
      ...frameworks.flatMap((framework) => ['-framework', framework]),
      join(import.meta.dir, 'protected-entry.m'),
      '-o',
      binary,
    ],
    { stderr: 'inherit' },
  )
  if (build.exitCode) throw Error('Could not build the AppKit probe.')
  if (!process.argv.includes('--build-only')) {
    const result = Bun.spawnSync([binary], {
      cwd: root,
      env: { HOME: root, TMPDIR: root, PATH: process.env.PATH },
      stdout: 'inherit',
      stderr: 'inherit',
      timeout: 15000,
    })
    if (result.exitCode !== 0) throw Error('The protected modal did not cancel and clear.')
  }
} finally {
  await rm(root, { recursive: true, force: true })
}
