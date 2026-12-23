import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { BridgeFiles } from './bridge-files.ts'
import { LocalDownloadStream } from './download-stream.ts'

test('Bridge downloads only new results automatically and never follows links', async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'bridge-home-')))
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, 'Downloads'))
  const prompts: string[] = []
  const policy = new BridgeFiles(async (action) => {
    prompts.push(action)
    return null
  }, home)
  const path = join(home, 'Downloads', 'Ngertiin', 'result.txt')
  t.mock.method(globalThis, 'fetch', async () => new Response('result'))
  const save = (path: string, overwrite: boolean) =>
    new Promise<string>((resolve) => {
      const stream = new LocalDownloadStream(undefined, policy)
      stream.addEventListener('message', (event) => {
        const result = JSON.parse(String(event.data))
        resolve(result.error ?? result.t)
      })
      stream.addEventListener('open', () =>
        stream.send(
          JSON.stringify({ path, overwrite, size: 6, url: 'https://example.invalid/file' }),
        ),
      )
    })
  assert.equal(await save(path, true), 'done')
  assert.equal(await save(path, false), 'file_exists')
  assert.equal(await save(path, true), 'transfer_denied')
  assert.equal(await save(join(home, 'elsewhere'), false), 'transfer_denied')
  await symlink(path, path + '.link')
  assert.equal(await save(path + '.link', true), 'transfer_denied')
  assert.equal(await readFile(path, 'utf8'), 'result')
  assert.deepEqual(prompts, ['Replace', 'Save'])
})

test('A folder grant is local to the running Bridge and does not cover replacement or changed files', async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'bridge-share-')))
  t.after(() => rm(home, { recursive: true, force: true }))
  const path = join(home, 'sample')
  await writeFile(path, 'original')
  const signal = new AbortController().signal
  let prompts = 0
  const bridge = new BridgeFiles(async () => (++prompts === 1 ? 'folder' : null), home)
  const grant = await bridge.authorize(path, 'Upload', false, signal)
  assert.equal((await grant.read()).toString(), 'original')
  await bridge.authorize(join(home, 'second'), 'Save', false, signal)
  await bridge.authorize(path, 'Upload', false, signal)
  assert.equal(prompts, 1)
  await assert.rejects(bridge.authorize(path, 'Save', true, signal), { code: 'transfer_denied' })
  await writeFile(path, 'changed')
  await assert.rejects(grant.read(), { code: 'transfer_denied' })
  const next = new BridgeFiles(async () => null, home)
  await assert.rejects(next.authorize(path, 'Upload', false, signal), { code: 'transfer_denied' })
})

test('Cancellation discards a pending folder grant', async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'bridge-cancel-')))
  t.after(() => rm(home, { recursive: true, force: true }))
  const controller = new AbortController()
  const bridge = new BridgeFiles(async () => {
    if (controller.signal.aborted) return null
    controller.abort()
    return 'folder'
  }, home)
  const path = join(home, 'sample')
  await assert.rejects(bridge.authorize(path, 'Save', false, controller.signal), {
    name: 'AbortError',
  })
  await assert.rejects(bridge.authorize(path, 'Save', false, new AbortController().signal), {
    code: 'transfer_denied',
  })
})
