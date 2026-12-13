import { expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { backgroundReceipt, backgroundReceiptCommand } from './background-operation'

test('detached host worker preserves progress, exact receipt and cancellation without replay', async () => {
  const home = await mkdtemp(join(tmpdir(), 'project-background-'))
  const run = (id: string, input?: { kind: string; command: string }, cancel = false) => {
    const result = Bun.spawnSync(['sh', '-c', backgroundReceiptCommand(id, input, cancel)], {
      env: { ...process.env, HOME: home },
    })

    expect(result.exitCode).toBe(0)

    return backgroundReceipt.parse(JSON.parse(result.stdout.toString()))
  }
  const observe = async (id: string, condition: (result: ReturnType<typeof run>) => boolean) => {
    const deadline = Date.now() + 10000

    do {
      const receipt = run(id)

      if (condition(receipt)) return receipt
      await Bun.sleep(100)
    } while (Date.now() < deadline)
    throw new Error('Host receipt did not become observable')
  }
  const first = 'a'.repeat(64),
    stopped = 'b'.repeat(64),
    stale = 'c'.repeat(64),
    preCancelled = 'd'.repeat(64)

  try {
    const launched = run(first, {
      kind: 'clone',
      command: `printf 'Receiving objects: 25%%\r' >&2; sleep 2; printf x >> "$HOME/effect"`,
    })

    expect(['starting', 'running']).toContain(launched.state)
    const working = await observe(
      first,
      (receipt) => receipt.state === 'running' && receipt.percent === 25,
    )

    expect(working.state).toBe('running')
    expect(await observe(first, (receipt) => receipt.state === 'succeeded')).toEqual({
      state: 'succeeded',
      exitCode: 0,
    })
    expect(run(first, { kind: 'clone', command: `printf x >> "$HOME/effect"` })).toEqual({
      state: 'succeeded',
      exitCode: 0,
    })
    expect(await readFile(join(home, 'effect'), 'utf8')).toBe('x')
    run(preCancelled, { kind: 'project_setup', command: `printf z >> "$HOME/effect"` }, true)
    expect(await observe(preCancelled, (receipt) => receipt.state === 'cancelled')).toEqual({
      state: 'cancelled',
      exitCode: 130,
    })
    expect(await readFile(join(home, 'effect'), 'utf8')).toBe('x')
    run(stopped, {
      kind: 'project_setup',
      command: `printf started > "$HOME/started"; sleep 20; printf y >> "$HOME/effect"`,
    })
    await observe(stopped, (receipt) => receipt.state === 'running')
    run(stopped, undefined, true)
    const result = await observe(stopped, (receipt) => receipt.state === 'cancelled')

    expect(result).toEqual({ state: 'cancelled', exitCode: 130 })
    expect(await readFile(join(home, 'effect'), 'utf8')).toBe('x')
    const imported = 'e'.repeat(64)

    run(imported, {
      kind: 'file_import',
      command: `printf 'Downloading attachment: 40%%\n' >&2; sleep 2; printf '{"size":6,"revision":"digest"}'`,
    })
    await observe(imported, (receipt) => receipt.state === 'running' && receipt.percent === 40)
    expect(await observe(imported, (receipt) => receipt.state === 'succeeded')).toEqual({
      state: 'succeeded',
      exitCode: 0,
      output: '{"size":6,"revision":"digest"}',
    })
    const receipt = join(home, '.ngertiin/project-receipts', stale)

    await Bun.write(
      join(receipt, 'progress'),
      JSON.stringify({
        state: 'running',
        heartbeat: Date.now() - 30000,
        startedAt: Date.now() - 40000,
      }),
    )
    expect(run(stale)).toEqual({ state: 'unknown' })
  } finally {
    run(stopped, undefined, true)
    await rm(home, { recursive: true, force: true })
  }
}, 25000)
