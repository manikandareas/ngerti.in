// Disposable API, test inbox and offline OpenCode on the installed desktop's real transport.
import { media } from './media'
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { backend, stopChild } from '../../desktop/scripts/installed-fixture'
import { offlineProvider } from '../../desktop/scripts/installed-offline'
import { piAnswer, piProvider } from './pi'

const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const children: Bun.Subprocess[] = []
let pi: Awaited<ReturnType<typeof piProvider>> | undefined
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
  await Bun.write(
    join(project, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Project</title>
    <style>body{font:18px system-ui;padding:24px}input,button{font:inherit}</style>
    <h1>Project · 雪</h1><input id="note"><button id="apply">Apply</button>
    <p id="result"></p><a href="#end">Last note</a>
    <p style="margin-top:100vh" id="end">Last note</p>
    <script>document.getElementById('apply').onclick = () => {
      document.getElementById('result').textContent = document.getElementById('note').value
    }</script>`,
  )
  git('add', 'notes.txt', 'index.html')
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
  if (process.env.NGERTIIN_TEST_PI_CLI) {
    pi = await piProvider(root, fixture.home, process.env.NGERTIIN_TEST_PI_CLI)
  }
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
  if (pi) console.log('Pi: pi-login, restart Full Local, seed-pi, check')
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
      if (action === 'pi-login' && pi) {
        await pi.configure((await request('/auth/me')).id)
      }
      if (action === 'seed' || (action === 'seed-pi' && pi)) {
        const provider = action === 'seed' ? 'opencode' : 'pi'
        const title = provider === 'pi' ? 'Pia' : 'Dara'
        const { teams } = await request('/teams')
        const teamId = teams.find((t: { name: string }) => t.name === 'Orbit Lab').id
        const { runtimes } = await request(`/teams/${teamId}/agent-runtimes`)
        const runtime = runtimes.find(
          (r: { id: string; online: boolean }) =>
            r.id.endsWith('_' + provider) && r.online !== false,
        )
        if (!runtime)
          throw Error('Sign into Orbit Lab in the installed reference and enable Full Local first.')
        const list = async (kind = '') =>
          (
            await request(
              `/agent/conversations?teamId=${teamId}&scope=mine&archived=exclude&sort=activity&limit=100${kind}`,
            )
          ).conversations
        const named = (c: { title: string }) => c.title === title
        let channel = (await list('&kind=channel')).find(named)
        if (!channel) {
          const bot =
            (await list()).find(named) ??
            (await request(`/agent/bots?teamId=${teamId}`, {
              title,
              agentRuntime: provider,
              runtimeId: runtime.id,
            }))
          channel = await request(`/agent/channels?teamId=${teamId}`, {})
          await request(`/agent/conversations/${channel.sessionId}/agents?teamId=${teamId}`, {
            sessionId: bot.sessionId,
          })
        }
        if (provider === 'pi') {
          await Bun.write(join(root, 'pi-answer.txt'), piAnswer)
          console.log('Pia ready for a public DM stream')
        } else console.log('Dara test message', 'desktop-test-direct-' + channel.sessionId)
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
  pi?.stop()
  for (const child of children.reverse()) await stopChild(child)
  await rm(root, { recursive: true, force: true })
}
// Bun can keep the interactive console open after cleanup until the next EOF.
process.exit(0)
