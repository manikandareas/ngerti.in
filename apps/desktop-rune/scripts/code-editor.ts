// Exercise Rune's project editor contract without opening any existing editor session.
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { writePrivate } from '../../desktop/scripts/profile'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PROJECT_FILE_PROGRAM } from '../../server/src/lib/agent/projects/file-program'
import { testCertificate, stopChild, until } from '../../desktop/scripts/installed-fixture'

const application = '/Applications/Visual Studio Code.app/Contents/MacOS/Code'
if (process.platform !== 'darwin' || !(await Bun.file(application).exists()))
  throw Error('This probe needs VS Code for macOS.')
const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const label = 'Visual Studio Code'
const children: Bun.Subprocess[] = []
let server: ReturnType<typeof Bun.serve> | undefined
try {
  const checkout = join(root, 'project')
  const user = join(root, 'profile')
  const home = join(root, 'Private account with spaces')
  for (const dir of [checkout, home, join(user, 'User')])
    await mkdir(dir, { mode: 0o700, recursive: true })
  const file = join(checkout, 'Review 雪.txt')
  const text = 'Private Rune editor check · 雪\n'
  await writeFile(file, text)
  await writeFile(
    join(user, 'User', 'settings.json'),
    JSON.stringify({
      'update.mode': 'none',
      'telemetry.telemetryLevel': 'off',
      'extensions.autoUpdate': false,
      'extensions.autoCheckUpdates': false,
      'window.restoreWindows': 'none',
      'workbench.startupEditor': 'none',
      'workbench.enableExperiments': false,
      'workbench.settings.enableNaturalLanguageSearch': false,
      'http.proxy': 'http://127.0.0.1:1',
      'http.proxySupport': 'override',
    }),
  )
  // The production host discovers the installed app, validates the file and
  // selects /usr/bin/open -a. Only this test child adds a new private instance.
  const flags = [
    '--user-data-dir=' + user,
    '--extensions-dir=' + join(root, 'extensions'),
    '--disable-extensions',
    '--disable-updates',
    '--disable-telemetry',
    '--skip-welcome',
    '--skip-release-notes',
    '--skip-add-to-recently-opened',
    '--use-mock-keychain',
    '--password-store=basic',
    '--disable-features=MacAppCodeSignClone',
    '--disable-background-networking',
    '--proxy-server=http://127.0.0.1:1',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--log',
    'trace',
  ]
  const isolate = `
    import cp from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    const launch = cp.execFileSync
    cp.execFileSync = (exe,args,options) => {
      if (exe !== '/usr/bin/open' || args.length !== 3 || args[0] !== '-a' ||
          args[1] !== '/Applications/Visual Studio Code.app' || args[2] !== process.env.TEST_FILE)
        throw Error('Unexpected editor')
      const env = ['HOME','TMPDIR','HTTP_PROXY','HTTPS_PROXY'].flatMap(k=>['--env', k+'='+process.env[k]])
      return launch(exe,['-n','-g', ...env, ...args, '--args', ...JSON.parse(process.env.TEST_FLAGS)],options)
    }
    syncBuiltinESMExports()
  `
  function host(command: object) {
    const encoded = Buffer.from(JSON.stringify({ root: checkout, ...command })).toString('base64')
    const result = Bun.spawnSync(
      ['node', '--input-type=module', '-e', isolate + '\n' + PROJECT_FILE_PROGRAM, encoded],
      {
        cwd: root,
        env: {
          PATH: process.env.PATH,
          HOME: root,
          TMPDIR: root,
          TEST_FLAGS: JSON.stringify(flags),
          TEST_FILE: file,
          HTTP_PROXY: 'http://127.0.0.1:1',
          HTTPS_PROXY: 'http://127.0.0.1:1',
        },
        stdout: 'pipe',
        stderr: 'ignore',
      },
    )
    if (result.exitCode || !JSON.parse(result.stdout.toString()).available.includes(label))
      throw Error('Production editor host failed')
  }
  const { key, cert, ca } = await testCertificate(root)
  let opened = false
  const route = '/_workspace/agent/conversations/project/project-workspace/editor?teamId=team'
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    async fetch(req) {
      const url = new URL(req.url)
      const denied = () => new Response(null, { status: 403 })
      if (
        req.method !== 'POST' ||
        url.pathname + url.search !== route ||
        req.headers.get('x-ngertiin-client') !== 'workspace' ||
        req.headers.has('cookie') ||
        req.headers.has('origin')
      )
        return denied()
      const body = (await req.json()) as {
        action?: string
        application?: string
        path?: string
        expectedWorkspace?: {
          path?: string
          workspaceId?: string
          computer?: { ownerId?: string; deviceId?: string }
        }
      }
      const ws = body.expectedWorkspace
      if (
        ws?.path !== checkout ||
        ws.workspaceId !== 'isolated' ||
        ws.computer?.ownerId !== 'owner' ||
        ws.computer.deviceId !== 'loopback'
      )
        return denied()
      if (body.action === 'applications') {
        host({ action: 'applications', path: '' })
        return Response.json({ available: [label] })
      }
      if (
        body.action !== 'open' ||
        body.application !== label ||
        body.path !== 'Review 雪.txt' ||
        opened
      )
        return denied()
      opened = true
      host({ action: 'open', application: label, path: 'Review 雪.txt' })
      const uri = pathToFileURL(file).href
      await until(
        'VS Code to open the selected file',
        async () => {
          // Window arguments alone do not establish that an editor opened.
          const logs = new Bun.Glob('profile/logs/**/{renderer,fileWatcher}.log')
          for await (const path of logs.scan({ cwd: root, absolute: true })) {
            const content = await Bun.file(path).text()
            if (content.includes("Started watching: '" + file + "'")) return true
            if (
              content.split('\n').some((line) => line.includes('[DEBOUNCE:') && line.includes(uri))
            )
              return true
          }
          return false
        },
        18000,
      )
      return Response.json({ available: [label] })
    },
  })
  writePrivate(join(home, 'profile.json'), {
    version: 2,
    managerId: crypto.randomUUID(),
    serverOrigin: 'https://127.0.0.1:' + server.port,
    serverCertificate: ca,
    projectRoot: home,
    uiPort: 4321,
  })
  const test = Bun.spawn(
    [
      'cargo',
      'test',
      '--locked',
      '--offline',
      '-j',
      '3',
      'isolated_editor_launch',
      '--',
      '--ignored',
      '--nocapture',
    ],
    {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, NGERTIIN_RUNE_EDITOR_FIXTURE: root },
      stdout: 'inherit',
      stderr: 'inherit',
    },
  )
  children.push(test)
  if ((await test.exited) || !opened) throw Error('The editor check failed')
  if ((await Bun.file(file).text()) !== text) throw Error('Editor did not confirm the same file')
  console.log(
    'Verified a real VS Code process accessed the exact disposable file and left its bytes unchanged.',
  )
} finally {
  server?.stop(true)
  for (const child of children.reverse()) await stopChild(child)
  const profile = join(root, 'profile')
  const owned = () =>
    Bun.spawnSync([
      '/usr/bin/pgrep',
      '-f',
      '^' + application + ' .*--user-data-dir=' + profile + '( |$)',
    ])
      .stdout.toString()
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(Number)
  for (const pid of owned()) {
    if (!Number.isSafeInteger(pid) || pid <= 1) continue
    const command = Bun.spawnSync([
      '/bin/ps',
      '-p',
      String(pid),
      '-o',
      'command=',
    ]).stdout.toString()
    if (
      command.startsWith(application + ' ') &&
      command.includes(' --user-data-dir=' + profile + ' ')
    ) {
      process.kill(pid, 'SIGTERM')
    }
  }
  await until('test VS Code to close', async () => owned().length === 0, 12000)
  await rm(root, { recursive: true, force: true })
}
