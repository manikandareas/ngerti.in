import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

test('headless worker syncs fixture skills and instructions, then observes a file change', { timeout: 20_000 }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ngertiin-setup-worker-'))
  const homeDir = path.join(root, 'home')
  const dataDir = path.join(root, 'state')
  const skillDir = path.join(homeDir, '.claude', 'skills', 'demo')

  await mkdir(skillDir, { recursive: true })
  await mkdir(dataDir)
  const skillPath = path.join(skillDir, 'SKILL.md')

  await writeFile(skillPath, '# Fixture skill')
  await writeFile(path.join(homeDir, '.claude', 'CLAUDE.md'), 'Fixture instructions')
  const teamId = '0123456789abcdef01234567'
  const prefix = `/_workspace/teams/${teamId}`
  const objects = new Map<string, string>()
  const instructions = new Map<string, { id: string; title: string; content: string }>()
  const errors: unknown[] = []
  const server = createServer(async (req, res) => {
    function reply(value: unknown, status = 200) {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    try {
      assert.equal(req.headers['x-ngertiin-client'], 'workspace')
      assert.equal(req.headers.cookie, 'ngertiin_session=synthetic')
      const url = new URL(req.url ?? '', 'http://127.0.0.1')

      assert.ok(url.pathname.startsWith(prefix))
      if (req.method === 'GET' && url.pathname === `${prefix}/skills/objects`) {
        assert.equal(url.searchParams.get('scope'), 'personal')

        return reply({ objects: [...objects].map(([key, value]) => ({ key, size: Buffer.byteLength(value) })) })
      }
      if (req.method === 'GET' && url.pathname === `${prefix}/instructions`) {
        return reply({ personal: [...instructions.values()], team: [], canManageTeam: false, limits: { titleChars: 120, contentChars: 8000, snippetsPerScope: 20, totalContentCharsPerScope: 24000 } })
      }
      const chunks: Buffer[] = []

      for await (const chunk of req) chunks.push(Buffer.from(chunk))
      const bytes = Buffer.concat(chunks)

      if (req.method === 'POST' && url.pathname === `${prefix}/skills/object`) {
        assert.equal(url.searchParams.get('scope'), 'personal')
        const headers = new Headers({ 'content-type': req.headers['content-type'] ?? '' })
        const form = await new Request(url, { method: 'POST', headers, body: bytes }).formData()
        const key = form.get('key')
        const file = form.get('file')

        assert.ok(typeof key === 'string' && file instanceof Blob)
        objects.set(key, await file.text())

        return reply({ key })
      }
      if (req.method === 'POST' && url.pathname === `${prefix}/instructions`) {
        const value = JSON.parse(bytes.toString())

        assert.equal(value.scope, 'personal')
        const item = { ...value, id: `fixture-${instructions.size}` }

        instructions.set(item.id, item)

        return reply(item, 201)
      }
      throw new Error(`Unexpected fixture request: ${req.method} ${url.pathname}`)
    } catch (error) {
      errors.push(error)
      reply({ error: { message: 'Fixture request failed' } }, 500)
    }
  })

  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()

  assert.ok(address && typeof address === 'object')
  const entry = process.env.NGERTIIN_SETUP_WORKER_ENTRY ?? fileURLToPath(new URL('./local-setup-worker.ts', import.meta.url))
  const worker = spawn(process.execPath, ['--max-old-space-size=128', '--experimental-strip-types', entry], {
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const exit = once(worker, 'exit')

  worker.stderr.on('data', () => {})
  const reader = createInterface({ input: worker.stdout, terminal: false })
  const lines = reader[Symbol.asyncIterator]()

  worker.stdin.write(JSON.stringify({ userId: 'synthetic', dataDir, homeDir, origin: `http://127.0.0.1:${address.port}`, sessionCookie: 'ngertiin_session=synthetic' }) + '\n')
  async function send(action: Record<string, unknown>) {
    worker.stdin.write(JSON.stringify({ teamId, ...action }) + '\n')
    const answer = await lines.next()

    assert.ok(!answer.done)
    const parsed = JSON.parse(answer.value)

    assert.equal(parsed.ok, true, parsed.error)

    return parsed.result
  }
  try {
    const status = await send({ action: 'status' })

    assert.equal(status.autoSync, false)
    assert.equal(status.folders[0].skills, 1)
    assert.equal(status.claudeMdChars, 'Fixture instructions'.length)
    assert.equal(objects.size, 0)
    const synced = await send({ action: 'sync' })

    assert.equal(synced.syncedSkills, 1)
    assert.equal(synced.instruction, 'synced')
    assert.equal(objects.get('skills/demo/SKILL.md'), '# Fixture skill')
    assert.equal([...instructions.values()][0]?.content, 'Fixture instructions')
    await send({ action: 'auto-sync', enabled: true })
    const before = Date.now() + 3000

    while ((await send({ action: 'status' })).running && Date.now() < before) await delay(20)
    await writeFile(skillPath, '# Fixture skill updated')
    const deadline = Date.now() + 12_000

    while (objects.get('skills/demo/SKILL.md') !== '# Fixture skill updated' && Date.now() < deadline) await delay(100)
    assert.equal(objects.get('skills/demo/SKILL.md'), '# Fixture skill updated')
    assert.equal(instructions.size, 1)
    await send({ action: 'auto-sync', enabled: false })
    assert.equal((await send({ action: 'status' })).autoSync, false)
    await writeFile(path.join(homeDir, '.claude', 'CLAUDE.md'), Buffer.alloc(1_000_001, 65))
    worker.stdin.write(JSON.stringify({ teamId, action: 'status' }) + '\n')
    const oversized = await lines.next()

    assert.ok(!oversized.done)
    const failure = JSON.parse(oversized.value)

    assert.equal(failure.ok, false)
    assert.match(failure.error, /larger than the setup instruction budget/)
    assert.equal([...instructions.values()][0]?.content, 'Fixture instructions')
    assert.deepEqual(errors, [])
    worker.stdin.end()
    assert.equal((await exit)[0], 0)
  } finally {
    reader.close()
    if (worker.exitCode === null) worker.kill()
    await exit.catch(() => {})
    server.closeAllConnections()
    server.close()
    await rm(root, { recursive: true, force: true })
  }
})
