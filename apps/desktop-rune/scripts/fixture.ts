// Disposable API, test inbox and offline OpenCode on the installed desktop's real transport.
import { media } from './media'
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { backend, stopChild } from '../../desktop/scripts/installed-fixture'
import { offlineProvider } from '../../desktop/scripts/installed-offline'

const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const children: Bun.Subprocess[] = []
let stop!: () => void
const shutdown = new Promise<void>((resolve) => {
  stop = resolve
})
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

try {
  const fixture = await backend(root, children)
  await media(root)
  const project = join(root, 'Project')
  await mkdir(project)
  const git = (...args: string[]) => {
    if (Bun.spawnSync(['git', ...args], { cwd: project }).exitCode)
      throw Error('Fixture Git setup failed')
  }
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Fixture')
  git('config', 'user.email', 'fixture@example.test')
  await Bun.write(join(project, 'notes.txt'), 'Paper · Ink · 雪\n')
  git('add', 'notes.txt')
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'Seed test project')
  git('branch', 'terminal-test')
  await mkdir(join(root, 'Samples'))
  await Bun.write(join(root, 'Samples', 'Sample 雪.txt'), 'Attached from the composer · 日本.')
  const env = {
    HOME: root,
    USERPROFILE: root,
    PATH: process.env.PATH,
    NGERTIIN_DESKTOP_HOME: fixture.home,
  }
  await offlineProvider(root, env)
  const email = 'rune@example.test'
  let cookie = ''
  async function request(path: string, body?: object) {
    const response = await fetch(fixture.origin + '/_workspace' + path, {
      tls: { ca: fixture.trust },
      redirect: 'error',
      method: body ? 'POST' : 'GET',
      headers: { 'x-ngertiin-client': 'workspace', 'content-type': 'application/json', cookie },
      body: body && JSON.stringify(body),
    })
    if (!response.ok) throw Error(`Fixture request failed (${response.status})`)
    for (const value of response.headers.getSetCookie()) {
      if (value.startsWith('ngertiin_session=')) cookie = value.split(';')[0]
    }
    return response.json()
  }
  await request('/auth/email/request-code', { email })
  await request('/auth/email/verify-code', { email, code: await fixture.readCode(email) })
  await request('/teams', { name: 'Orbit Lab' })
  await request('/teams', { name: 'Studio' })
  let tauri: Bun.Subprocess | undefined
  console.log('Fixture ready', root)
  console.log('Commands: tauri, code <name>@example.test, sessions, seed, check, quit')
  if (process.env.NGERTIIN_TEST_BOX === 'synthetic')
    console.log('Synthetic display: box-start, box-close')
  const commands = console[Symbol.asyncIterator]()
  for (;;) {
    const command = await Promise.race([commands.next(), shutdown])
    if (!command || command.done) break
    const line = command.value
    const [action, address] = line.trim().split(' ')
    if (action === 'quit') break
    try {
      if (
        process.env.NGERTIIN_TEST_BOX === 'synthetic' &&
        (action === 'box-start' || action === 'box-close')
      ) {
        const { id: userId } = await request('/auth/me')
        const { teams } = await request('/teams')
        const teamId = teams.find((t: { name: string }) => t.name === 'Orbit Lab').id
        await fixture.testTunnel({ step: action, userId, teamId })
        console.log(action === 'box-start' ? 'Disposable Box ready' : 'Display input released')
      }
      if (action === 'code' && /^[a-z]+@example\.test$/.test(address)) {
        console.log(await fixture.readCode(address))
      }
      if (action === 'tauri' && process.argv[2] && tauri?.exitCode !== null) {
        const started = Date.now()
        tauri = Bun.spawn([resolve(process.argv[2])], {
          cwd: root,
          env,
          detached: true,
          stdin: 'ignore',
          stdout: 'ignore',
          stderr: 'ignore',
        })
        children.push(tauri)
        console.log('Tauri started', tauri.pid, 'epoch', started)
      }
      if (action === 'sessions') {
        const { sessions } = await request('/auth/sessions')
        for (const { current, lastUsedAt, expiresAt } of sessions) {
          if (!current) console.log('Client session', lastUsedAt, expiresAt)
        }
      }
      if (action === 'seed') {
        const { teams } = await request('/teams')
        const teamId = teams.find((t: { name: string }) => t.name === 'Orbit Lab').id
        const { runtimes } = await request(`/teams/${teamId}/agent-runtimes`)
        const runtime = runtimes.find(
          (r: { id: string; online: boolean }) => r.id.endsWith('_opencode') && r.online !== false,
        )
        if (!runtime)
          throw Error('Sign into Orbit Lab in the installed reference and enable Full Local first.')
        const list = async (kind = '') =>
          (
            await request(
              `/agent/conversations?teamId=${teamId}&scope=mine&archived=exclude&sort=activity&limit=100${kind}`,
            )
          ).conversations
        const findDara = (c: { title: string }) => c.title === 'Dara'
        const bot =
          (await list()).find(findDara) ??
          (await request(`/agent/bots?teamId=${teamId}`, {
            title: 'Dara',
            agentRuntime: 'opencode',
            runtimeId: runtime.id,
          }))
        let channel = (await list('&kind=channel')).find(findDara)
        if (!channel) {
          channel = await request(`/agent/channels?teamId=${teamId}`, {})
          await request(`/agent/conversations/${channel.sessionId}/agents?teamId=${teamId}`, {
            sessionId: bot.sessionId,
          })
        }
        console.log('Dara test message', 'desktop-test-direct-' + channel.sessionId)
      }
      if (action === 'check') {
        // A cold Cargo build can outlast the inbox timeout.
        const build = Bun.spawn(['cargo', 'test', '--locked', '--no-run'], {
          cwd: join(import.meta.dir, '..'),
          stdout: 'ignore',
          stderr: 'inherit',
        })
        children.push(build)
        if (await build.exited) throw Error('Rune test build failed')
        const test = Bun.spawn(
          ['cargo', 'test', '--locked', 'workspace_flow', '--', '--ignored', '--nocapture'],
          {
            cwd: join(import.meta.dir, '..'),
            env: { ...process.env, NGERTIIN_RUNE_FIXTURE: root },
            detached: true,
            stdin: 'pipe',
            stdout: 'pipe',
            stderr: 'pipe',
          },
        )
        children.push(test)
        const output = Promise.all([
          new Response(test.stdout).text(),
          new Response(test.stderr).text(),
        ])
        try {
          const code = await Promise.race([fixture.readCode(email), test.exited.then(() => null)])
          if (code) test.stdin.write(code + '\n')
        } finally {
          test.stdin.end()
        }
        const status = await test.exited
        const [out, err] = await output
        if (status) console.error(err)
        else for (const line of err.split('\n')) if (line.startsWith('Verified ')) console.log(line)
        console.log(out, 'Check exit', status)
      }
    } catch (e) {
      console.error(e instanceof Error ? e.message : 'Fixture command failed')
    }
  }
} finally {
  for (const child of children.reverse()) await stopChild(child)
  await rm(root, { recursive: true, force: true })
}
// Bun can keep the interactive console open after cleanup until the next EOF.
process.exit(0)
