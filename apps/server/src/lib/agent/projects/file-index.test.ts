import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PROJECT_FILE_PROGRAM } from './file-program'

async function index(root: string) {
  const input = Buffer.from(JSON.stringify({ root, action: 'index', path: '' })).toString('base64')
  const child = Bun.spawn(['node', '--input-type=module', '-e', PROJECT_FILE_PROGRAM, '--', input])

  return JSON.parse(await new Response(child.stdout).text()) as {
    paths: string[]
    truncated: boolean
  }
}

test('index lists checkout files, honouring .gitignore in a repository and skipping build folders otherwise', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'project-index-')))

  try {
    await mkdir(join(root, 'src/deep'), { recursive: true })
    await mkdir(join(root, 'node_modules/pkg'), { recursive: true })
    await writeFile(join(root, 'src/deep/App.tsx'), '')
    await writeFile(join(root, 'node_modules/pkg/index.js'), '')
    await writeFile(join(root, 'ignored.log'), '')
    await writeFile(join(root, '.gitignore'), 'node_modules\n*.log\n')

    const plain = await index(root)

    expect(plain.paths.toSorted()).toEqual(['.gitignore', 'ignored.log', 'src/deep/App.tsx'])

    Bun.spawnSync(['git', 'init', '-q'], { cwd: root })
    const repository = await index(root)

    expect(repository).toEqual({ paths: ['.gitignore', 'src/deep/App.tsx'], truncated: false })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
