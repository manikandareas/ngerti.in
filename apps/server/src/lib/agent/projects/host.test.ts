import { mkdtemp, mkdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'bun:test'

import { inspectRootCommand, parseProjectRoot } from './host'

test('host folder inspection preserves shell metacharacters and resolves real paths', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'ngertiin-project-'))

  try {
    const root = join(temporary, "a 'quoted' $folder")
    const alias = join(temporary, 'alias')

    await mkdir(root)
    await symlink(root, alias)
    const run = (command: string) => {
      const result = Bun.spawnSync(['bash', '-c', command])

      expect(result.exitCode).toBe(0)

      return result.stdout.toString()
    }

    run(`cd -- '${root.replaceAll("'", "'\\''")}' && git init -q`)
    const direct = parseProjectRoot(run(inspectRootCommand(root)))
    const linked = parseProjectRoot(run(inspectRootCommand(alias)))

    expect(direct).toEqual(linked)
    expect(direct.rootPath.endsWith("a 'quoted' $folder")).toBe(true)
    expect(direct.repositoryRoot).toBe(direct.rootPath)
    expect(() => parseProjectRoot('not a host response')).toThrow()
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
})
