// Run in an isolated Linux Node 24 container with the repository mounted read-only.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WORKSPACE_EXPORT_PROGRAM } from '../../../apps/server/src/lib/claude-code-preview/workspace-export-program.ts'

const dir = await mkdtemp(join(tmpdir(), 'private-documents-'))
const workspace = join(dir, 'workspace')
function request(input) {
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', WORKSPACE_EXPORT_PROGRAM],
    {
      input: JSON.stringify({ workspace, ...input }),
      encoding: 'utf8',
      timeout: 10_000,
      env: {},
    },
  )
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}
try {
  const reports = join(workspace, 'reports')
  await mkdir(reports, { recursive: true })
  const content = Buffer.alloc(500_000, 65)
  const sales = join(reports, 'sales.csv')
  await writeFile(sales, content)
  const outside = join(dir, 'outside.txt')
  await writeFile(outside, 'excluded')
  await link(outside, join(workspace, 'linked.txt'))
  await symlink(outside, join(workspace, 'file.txt'))
  await symlink(dir, join(workspace, 'subdir'))
  await mkdir(join(workspace, '.private'))
  for (const name of [
    '.private/log.txt',
    'user-token.txt',
    'login.csv',
    'AGENTS.md',
    'passwords.txt',
    'key.pem',
    'config.txt',
  ]) {
    await writeFile(join(workspace, name), 'excluded')
  }
  const index = request({ action: 'exportIndex' })
  assert.equal(index.files.length, 1)
  const [file] = index.files
  assert.equal(file.path, 'reports/sales.csv')
  assert.equal(file.size, content.length)
  const chunk = { action: 'exportChunk', sha256: file.tag, size: 0, path: file.path }
  const read = (size) => Buffer.from(request({ ...chunk, size }).data, 'base64')
  assert.deepEqual(Buffer.concat([read(0), read(480 * 1024)]), content)
  for (const path of [
    '../outside.txt',
    'subdir/outside.txt',
    '/outside.txt',
    'file.txt',
    'linked.txt',
    '.private/log.txt',
  ]) {
    assert.deepEqual(request({ ...chunk, path }), {})
  }
  await writeFile(sales, 'changed')
  assert.deepEqual(request(chunk), {})
  console.log(
    JSON.stringify({
      privateDocuments: 1,
      bytes: content.length,
      changedFileRefused: true,
      excluded: true,
    }),
  )
} finally {
  await rm(dir, { recursive: true, force: true })
}
