// One private synthetic display. The Rust test authenticates with its own inbox code.
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backend, stopChild, until } from '../../desktop/scripts/installed-fixture'

const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const children: Bun.Subprocess[] = []
process.env.NGERTIIN_TEST_BOX = 'synthetic'
try {
  const fixture = await backend(root, children)
  const test = Bun.spawn(
    ['cargo', 'test', '--locked', 'synthetic_box', '--', '--ignored', '--nocapture'],
    {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, NGERTIIN_RUNE_FIXTURE: root },
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'inherit',
    },
  )
  children.push(test)
  let completed = false
  let buffer = ''
  const decoder = new TextDecoder()
  for await (const chunk of test.stdout) {
    buffer += decoder.decode(chunk, { stream: true })
    while (buffer.includes('\n')) {
      const idx = buffer.indexOf('\n')
      const line = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 1)
      let response = 'ok'
      if (line === 'box-inbox') {
        response = await fixture.readCode('viewer@example.test')
      } else if (line.startsWith('box-')) {
        const [step, userId, teamId] = line.split(' ')
        if (step === 'box-released') {
          const control = Bun.file(join(root, 'test-box', '7.xdg', 'instabox-control'))
          await until(
            'automatic input release',
            async () => (await control.text()) === 'agent\n',
            5000,
          )
        } else {
          if (!['box-start', 'box-control', 'box-close'].includes(step))
            throw Error('Unknown checkpoint')
          await fixture.testTunnel({ step, userId, teamId, coldStart: true })
          if (step === 'box-close') completed = true
        }
      } else continue
      test.stdin.write(response + '\n')
      await test.stdin.flush()
    }
  }
  if ((await test.exited) || !completed) throw Error('Display probe failed')
} finally {
  for (const child of children.reverse()) await stopChild(child)
  await rm(root, { recursive: true, force: true })
}
