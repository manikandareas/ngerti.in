import { expect, test } from 'bun:test'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pullContextCommand } from './pull-context'

test('GitHub remote context reads effective push/fetch endpoints without returning URL credentials or ambiguous targets', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'project-pr-context-')))
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(['git', '-C', root, ...args])

    if (result.exitCode) throw new Error(result.stderr.toString())

    return result.stdout.toString().trimEnd()
  }

  try {
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Fixture')
    git('config', 'user.email', 'fixture@example.test')
    await writeFile(join(root, 'file.txt'), 'one')
    git('add', '-A')
    git('commit', '-qm', 'initial')
    git('switch', '-c', 'feature/one')
    git(
      'remote',
      'add',
      'origin',
      'https://fixture-user:fixture-secret@github.com/example/upstream.git',
    )
    git('remote', 'set-url', '--push', 'origin', 'git@github.com:example/fork.git')
    git('remote', 'add', 'ssh', 'ssh://git@ssh.github.com:443/example/ssh.git')
    git('remote', 'add', 'local', root)
    git('remote', 'add', 'wrong', 'https://github.com.example.test/example/repo.git')
    git('remote', 'add', 'multi', 'https://github.com/example/one.git')
    git('remote', 'set-url', '--add', '--push', 'multi', 'https://github.com/example/one.git')
    git('remote', 'set-url', '--add', '--push', 'multi', 'https://github.com/example/two.git')
    git('config', 'url.https://github.com/example/.insteadOf', 'fixture:')
    git('remote', 'add', 'rewrite', 'fixture:rewritten.git')
    const result = Bun.spawnSync(['sh', '-c', pullContextCommand(root)])

    expect(result.exitCode).toBe(0)
    const output = result.stdout.toString()

    expect(output).not.toContain('fixture-secret')
    expect(output).not.toContain('fixture-user')
    expect(output).not.toContain(root)
    const context = JSON.parse(output)

    expect(context.head).toBe('feature/one')
    expect(context.commit).toBe(git('rev-parse', 'HEAD'))
    expect(context.dirty).toBe(false)
    expect(context.remotes).toEqual([
      { name: 'local', fetch: null, push: null },
      { name: 'multi', fetch: 'example/one', push: null },
      { name: 'origin', fetch: 'example/upstream', push: 'example/fork' },
      { name: 'rewrite', fetch: 'example/rewritten', push: 'example/rewritten' },
      { name: 'ssh', fetch: 'example/ssh', push: 'example/ssh' },
      { name: 'wrong', fetch: null, push: null },
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
