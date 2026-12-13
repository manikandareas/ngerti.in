import { byCodeUnit } from '../sort-order'
import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PROJECT_FILE_PROGRAM } from './file-program'

const data = Buffer.from([0, 255, 13, 1, 0, 128])

test('attachment import is binary-safe, bounded, no-overwrite and refuses symlink destinations', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'project-import-')))
  const staging = await realpath(await mkdtemp(join(tmpdir(), 'project-import-receipt-')))
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let arrived: () => void = () => {}
  const requestArrived = new Promise<void>((resolve) => {
    arrived = resolve
  })
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname

      if (path === '/race') {
        arrived()
        await gate
      }
      if (path === '/redirect') return Response.redirect(new URL('/data', request.url).toString())

      return new Response(path === '/short' ? data.subarray(0, 2) : data)
    },
  })
  const run = async (path: string, url: string, size = data.length, background = false) => {
    const input = Buffer.from(
      JSON.stringify({
        root,
        path,
        action: 'import',
        background,
        url: `http://127.0.0.1:${server.port}${url}`,
        size,
      }),
    ).toString('base64')
    const child = Bun.spawn(
      ['node', '--input-type=module', '-e', PROJECT_FILE_PROGRAM, '--', input],
      {
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...process.env, NGERTIIN_PROJECT_RECEIPT: staging },
      },
    )
    const [status, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])

    if (background) expect(stderr).toContain('Downloading attachment: 0%')
    else expect(stderr).toBe('')

    return { status, stdout }
  }

  try {
    const actual = await run('binary.dat', '/data')

    expect(actual.status).toBe(0)
    expect(JSON.parse(actual.stdout)).toEqual({
      size: data.length,
      revision: createHash('sha256').update(data).digest('hex'),
    })
    expect(await readFile(join(root, 'binary.dat'))).toEqual(data)
    expect((await run('binary.dat', '/data')).status).toBe(17)
    expect((await run('short.dat', '/short')).status).toBe(24)
    expect((await run('long.dat', '/data', 2)).status).toBe(24)
    expect((await run('redirect.dat', '/redirect')).status).not.toBe(0)
    await symlink(tmpdir(), join(root, 'out'))
    expect((await run('out/blocked', '/data')).status).toBe(18)
    const racing = run('race.dat', '/race', data.length, true)

    await requestArrived
    expect((await readdir(root)).sort(byCodeUnit)).toEqual(['binary.dat', 'out'])
    expect(await readdir(staging)).toHaveLength(1)
    await writeFile(join(root, 'race.dat'), 'external write')
    release()
    expect((await racing).status).toBe(17)
    expect(await readFile(join(root, 'race.dat'), 'utf8')).toBe('external write')
    expect((await readdir(root)).sort(byCodeUnit)).toEqual(['binary.dat', 'out', 'race.dat'])
    expect(await readdir(staging)).toEqual([])
  } finally {
    release()
    await server.stop(true)
    await rm(root, { recursive: true, force: true })
    await rm(staging, { recursive: true, force: true })
  }
}, 15000)
