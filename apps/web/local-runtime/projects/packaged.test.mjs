import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'node:http'

const windows = process.platform === 'win32'
const bin =
  process.env.NGERTIIN_TEST_RUNTIME ??
  path.resolve(import.meta.dirname, '../../../../.dev/tauri-stage/local-runtime')
const node = path.join(bin, windows ? 'node.exe' : 'node')
const program = path.join(bin, 'project-host.mjs')
const wire = (name) => name.replaceAll('\\', '/')
const encoded = (data) => Buffer.from(JSON.stringify(data)).toString('base64url')
const command = (work) => 'ngertiin-project-v1:' + encoded(work)
const reference = (key) => 'refs/ngertiin/checkpoints/' + key.repeat(64) + '/restore'
const line = (text) => text.trim().split('\n')[0]
const snapshot = (text) => {
  const [commit, , head, indexTree] = text.trim().split('\n')
  return { commit, head, indexTree }
}

function fixture(t) {
  const root = wire(fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'Project 東京 '))))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const env = {
    ...process.env,
    HOME: root,
    USERPROFILE: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(root, 'empty'),
  }
  if (windows) {
    const location = execFileSync('where.exe', ['git.exe'], { encoding: 'utf8' })
      .trim()
      .split(/\r?\n/)[0]
    const git = path.resolve(location, '../../bin')
    env.NGERTIIN_PROJECT_GIT = path.join(git, 'git.exe')
    env.NGERTIIN_PROJECT_BASH = path.join(git, 'bash.exe')
  }
  const source = root + "/Demo ' 日本"
  const git = (...args) =>
    execFileSync('git', ['-C', source, ...args], { env, encoding: 'utf8' }).trim()
  const options = {
    cwd: bin,
    env: {
      ...env,
      GIT_DIR: path.join(root, 'wrong git dir'),
      GIT_WORK_TREE: root,
      GIT_INDEX_FILE: path.join(root, 'poisoned index'),
    },
    timeout: 30000,
    encoding: 'utf8',
    windowsHide: true,
  }
  function call(request, expected = 0) {
    const observer = request.op === 'background'
    const result =
      windows && !observer
        ? spawnSync(path.join(bin, 'openab.exe'), ['--desktop-project'], {
            ...options,
            input: encoded(request),
          })
        : spawnSync(node, [program, observer ? '--observe' : '--work'], {
            ...options,
            input: encoded(request),
          })
    assert.equal(
      result.status,
      expected,
      request.op +
        ' ' +
        (request.input?.action ?? '') +
        ' status ' +
        result.status +
        ' ' +
        (result.error?.message ?? ''),
    )
    return result.stdout
  }
  function invoke(op, data = {}, expected = 0) {
    return call({ op, path: source, ...data }, expected)
  }
  const probe = spawnSync(node, [program, '--probe'], options)
  assert.equal(probe.status, 0, 'The packaged worker must verify its runtime and Git')
  assert.equal(call({ op: 'home' }).trim(), root)
  invoke('provision', { initGit: true })
  git('config', 'user.name', 'Local Tester')
  git('config', 'user.email', 'fixture@example.invalid')
  git('config', 'core.autocrlf', 'false')
  fs.writeFileSync(path.join(source, 'hello.txt'), 'one\r\n')
  git('add', '--', 'hello.txt')
  git('commit', '-qm', 'base')
  return { root, git, source, invoke, call }
}

test('packaged project operations preserve identity, edits and durable results', async (t) => {
  const { root, git, source, call, invoke } = fixture(t)
  assert.equal(invoke('inspect'), source + '\n\0' + source + '\n\0')
  assert.equal(invoke('common').trim(), source + '/.git')
  if (windows)
    assert.equal(invoke('inspect', { path: source.toLowerCase() }).split('\n')[0], source)
  assert.ok(call({ op: 'browse' }).includes("Demo ' 日本"))
  const rel = 'Crème 東京.txt'
  const body = 'ü'.repeat(22000) + '\r\n'
  const input = { action: 'write', path: rel, text: body, expectedRevision: null }
  const first = JSON.parse(invoke('file', { input }))
  assert.ok(first.revision)
  invoke('file', { input }, 17)
  const file = JSON.parse(invoke('file', { input: { action: 'read', path: rel } }))
  assert.equal(Buffer.from(file.data, 'base64').toString(), body)
  const search = JSON.parse(
    invoke('file', { input: { action: 'search', query: '東京', path: '' } }),
  )
  assert.ok(search.entries.some((row) => row.path === rel))
  invoke('file', { input: { ...input, path: '../outside' } }, 18)
  if (windows)
    for (const name of ['AUX.txt', 'file:stream', '..\\outside', 'dot. '])
      invoke('file', { input: { ...input, path: name } }, 18)
  const junction = path.join(source, 'linked')
  fs.symlinkSync(root, junction, windows ? 'junction' : 'dir')
  invoke('file', { input: { ...input, path: 'linked/escaped.txt' } }, 18)
  fs.unlinkSync(junction)
  const revision = line(invoke('state'))
  const mutation = { action: 'stage', paths: [rel], expectedRevision: revision }
  invoke('file', {
    input: { ...input, expectedRevision: first.revision, text: 'A second change\r\n' },
  })
  invoke('mutate', { input: mutation }, 19)
  const work = {
    op: 'mutate',
    path: source,
    input: { ...mutation, expectedRevision: line(invoke('state')) },
  }
  const id = 'a'.repeat(64)
  const save = { op: 'receipt', id, canCreate: true, command: command(work), outputLimit: 1024 }
  assert.equal(call(save), 'NGERTIIN_RECEIPT:0\n')
  assert.equal(call(save), 'NGERTIIN_RECEIPT:0\n')
  assert.equal(
    call({ op: 'receipt', id, canCreate: false, outputLimit: 0 }),
    'NGERTIIN_RECEIPT:0\n',
  )
  fs.mkdirSync(path.join(root, '.ngertiin/project-receipts', 'b'.repeat(64)))
  call({ ...save, id: 'b'.repeat(64) }, 75)
  assert.ok(git('diff', '--cached', '--name-only', '-z').includes(rel))
  invoke('mutate', {
    input: { action: 'commit', message: 'Initial review', expectedRevision: line(invoke('state')) },
  })
  const initial = snapshot(invoke('snapshot', { reference: reference('a') }))
  assert.equal(initial.head, git('rev-parse', 'HEAD'))
  fs.writeFileSync(source + '/hello.txt', 'two\r\n')
  git('add', 'hello.txt')
  fs.writeFileSync(source + '/hello.txt', 'three\r\n')
  const edited = snapshot(invoke('snapshot', { reference: reference('b') }))
  assert.notEqual(edited.commit, initial.commit)
  assert.match(
    invoke('patch', {
      args: ['diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--', 'hello.txt'],
    }),
    /\+three/,
  )
  const restore = { expected: edited, target: initial, backupRef: reference('c') }
  invoke('restore', { ...restore, preflight: true })
  fs.writeFileSync(source + '/hello.txt', 'unreviewed')
  invoke('restore', restore, 24)
  assert.equal(fs.readFileSync(source + '/hello.txt', 'utf8'), 'unreviewed')
  fs.writeFileSync(source + '/hello.txt', 'three\r\n')
  invoke('restore', restore)
  assert.equal(fs.readFileSync(source + '/hello.txt', 'utf8'), 'one\r\n')
  assert.equal(git('status', '--porcelain'), '')
  invoke('restore', { expected: initial, target: edited, backupRef: reference('d') })
  assert.equal(fs.readFileSync(source + '/hello.txt', 'utf8'), 'three\r\n')
  assert.equal(git('show', ':hello.txt'), 'two')
  assert.ok(!fs.existsSync(root + '/poisoned index'))
})

test('parallel worktrees, independent edits, checkout cleanup and re-creation', (t) => {
  const { root, source, git, invoke } = fixture(t)
  const baseCommit = git('rev-parse', 'HEAD')
  const path = root + '/.ngertiin/project-worktrees/project/task1'
  const branch = 'demo/one'
  const plan = { destination: path, branch, baseCommit }
  assert.equal(
    invoke('base', { branch, ref: 'HEAD', includeHome: true }),
    baseCommit + '\n' + root + '\n',
  )
  invoke('worktree', plan)
  invoke('worktree', { ...plan, destination: path + 'b', branch: 'demo/two' })
  fs.writeFileSync(path + 'b/hello.txt', 'keep this edit')
  fs.writeFileSync(source + '/hello.txt', 'keep main work')
  const input = {
    root: path,
    projectRoot: source,
    projectId: 'project',
    workspaceId: 'task1',
    mode: 'preview',
    repos: [
      {
        relativePath: '',
        path,
        sourcePath: source,
        branch,
        commit: baseCommit,
        commonDir: source + '/.git',
      },
    ],
  }
  const operation = (mode) => JSON.parse(invoke('retention', { path, input: { ...input, mode } }))
  assert.ok(operation('preview').eligible)
  fs.writeFileSync(path + '/pending', 'keep')
  assert.ok(!operation('preview').eligible)
  fs.unlinkSync(path + '/pending')
  assert.ok(operation('remove').eligible)
  assert.ok(!fs.existsSync(path))
  assert.ok(operation('recreate').eligible)
  assert.equal(fs.readFileSync(path + '/hello.txt', 'utf8'), 'one\r\n')
  assert.equal(fs.readFileSync(path + 'b/hello.txt', 'utf8'), 'keep this edit')
  assert.equal(fs.readFileSync(source + '/hello.txt', 'utf8'), 'keep main work')
})

test('background attachment and cancellation survive a disconnected observer', async (t) => {
  const { source, call } = fixture(t)
  const data = Buffer.from('disposable attachment')
  const server = createServer((_, response) => response.end(data))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const op = 'background'
  const id = 'c'.repeat(64)
  const work = {
    op: 'file',
    path: source,
    input: {
      path: 'saved.txt',
      action: 'import',
      background: true,
      size: data.length,
      url: 'http://127.0.0.1:' + server.address().port + '/file',
    },
  }
  const start = (id, kind, request) =>
    JSON.parse(call({ op, id, input: { kind, command: command(request) } }))
  const poll = (id, cancel = false) => JSON.parse(call({ op, id, cancel }))
  async function terminal(id) {
    for (let n = 0; n < 45; n++) {
      await delay(150)
      const result = poll(id)
      if (['succeeded', 'failed', 'cancelled'].includes(result.state)) return result
    }
    assert.fail('The native operation must settle')
  }
  start(id, 'file_import', work)
  const done = await terminal(id)
  assert.equal(done.state, 'succeeded')
  assert.equal(JSON.parse(done.output).size, data.length)
  assert.deepEqual(fs.readFileSync(source + '/saved.txt'), data)
  const action = 'd'.repeat(64)
  start(action, 'project_action', {
    op: 'action',
    path: source,
    command: 'echo active > running && sleep 20 && echo late > late',
  })
  for (let i = 0; i < 50 && !fs.existsSync(source + '/running'); i++) await delay(100)
  assert.ok(fs.existsSync(source + '/running'))
  poll(action, true)
  assert.equal((await terminal(action)).state, 'cancelled')
  assert.ok(!fs.existsSync(source + '/late'))
})
