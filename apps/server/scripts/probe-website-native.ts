// Run through the desktop's protected-login.mjs with a disposable local replica set.
// Both listeners use ephemeral loopback ports. The application sees no website input.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { openProbe } from './probe-website-fixture'
import { generateCertificate, verifyNativeFields } from './probe-website-platform'

assert.ok(['darwin', 'linux', 'win32'].includes(process.platform))
const home = await mkdtemp(join(tmpdir(), 'ngertiin-signin-'))
const pem = join(home, 'fixture-cert.pem')
const key = join(home, 'fixture-key.pem')

generateCertificate(key, pem)
const form = (action: string, fields: string, button: string) =>
  `<form method="post" action="${action}">${fields}<button>${button}</button></form>`
const username = '<input name="username">'
const password = '<input name="password" type="password">'
const full = form('/login', username + password, 'Sign in')
const first = form('/login', username, 'Next')
const second = form('/login', password, 'Sign in')
const code = form('/verify', '<input name="code" type="password">', 'Verify')
const marker = /ngertiin-fixture-(user|password|code)-|probe_cookie_|__Host-session=/
const hostname = '127.0.0.1'
let mode = 'ok',
  submissions = 0,
  reports = 0,
  codeChecks = 0,
  leaks = 0
const cookies = new Set<string>()

function issue(body: string | null, status: number) {
  const token = `__Host-session=probe_cookie_${randomUUID()}`

  cookies.add(token)

  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html',
      'set-cookie': `${token}; Path=/; Secure; HttpOnly; SameSite=Strict`,
    },
  })
}
const page = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } })
const portal = Bun.serve({
  hostname,
  port: 0,
  tls: { key: Bun.file(key), cert: Bun.file(pem) },
  async fetch(req) {
    const url = new URL(req.url)
    const session = req.headers.get('cookie') ?? ''

    if (url.pathname === '/login' && req.method === 'GET') {
      if (session) {
        leaks++

        return new Response(null, { status: 403 })
      }
      if (mode === 'redirect') return Response.redirect(`${url.origin}/elsewhere`)
      if (mode === 'frame') return page(`${full}<iframe></iframe>`)
      if (mode === 'ambiguous') return page(full + full)
      if (mode === 'port')
        return page(full.replace('action="/login"', 'action="https://127.0.0.1:1/login"'))
      if (mode === 'script') return page(`<script>throw 0</script>${full}`)

      return page(mode === 'split' ? first : full)
    }
    if (url.pathname === '/login' && req.method === 'POST') {
      const input = await req.formData()

      submissions++
      if (mode === 'split' && !session && input.has('username') && !input.has('password'))
        return issue(second, 200)
      const valid =
        mode === 'split'
          ? cookies.delete(session) && !input.has('username')
          : !session && String(input.get('username')).startsWith('ngertiin-fixture-user-')

      if (
        mode === 'wrong' ||
        !valid ||
        !String(input.get('password')).startsWith('ngertiin-fixture-password-')
      )
        return new Response(null, { status: 401 })
      if (mode === 'lost') return new Response(null, { status: 503 })
      if (mode === 'otp') return issue(code, 202)
      if (mode === 'captcha') return issue('<iframe></iframe>', 202)
      if (mode === 'post-redirect') return Response.redirect(`${url.origin}/elsewhere`, 307)

      return issue(null, 204)
    }
    if (url.pathname === '/verify' && req.method === 'POST' && cookies.delete(session)) {
      codeChecks++
      const input = await req.formData()

      return String(input.get('code')).startsWith('ngertiin-fixture-code-')
        ? issue(null, 204)
        : new Response(null, { status: 403 })
    }
    if (url.pathname === '/report' && req.method === 'GET' && cookies.delete(session)) {
      reports++

      return Response.json({
        year: 2026,
        month: 12,
        presentDays: 18,
        absentDays: 2,
        ...(mode === 'echo' ? { unexpected: 'ngertiin-fixture-user-echo' } : {}),
      })
    }
    if (url.pathname === '/elsewhere') leaks++

    return new Response(null, { status: 403 })
  },
})
const url = `https://127.0.0.1:${portal.port}/login`
const { database, close } = await openProbe(url)
const { app } = await import('@/index-app')
const { signInWithVerifiedEmail } = await import('@/lib/identity/auth')
const { createUserSession } = await import('@/lib/identity/sessions')
const { createTeamForUser } = await import('@/lib/identity/team-enrollment')
const { agentConversations } = await import('@/lib/agent/db/shared')
const { agentRuns } = await import('@/lib/agent/run-activity')
const { setupWebsiteCredentialIndexes, requests } = await import('@/lib/website-credentials/store')
const { requestAccess, protectedTab } = await import('@/lib/website-credentials/access')
const { localQueues } = await import('@/lib/agent/pending-message-store')
const user = await signInWithVerifiedEmail('synthetic@example.invalid', { operator: true })
const team = await createTeamForUser(user.id, 'Portal test')
const token = await createUserSession(user.id)
const sessionId = randomUUID()
const now = new Date()

await agentConversations().insertOne({
  userId: user.id,
  teamId: team.id,
  sessionId,
  title: 'Attendance',
  generalAccess: 'none',
  runtimeId: 'isolated',
  avatar: 'sample',
  firstMessage: 'Retrieve a report',
  messageCount: 1,
  createdAt: now,
  lastActiveAt: now,
})
await setupWebsiteCredentialIndexes()
async function ask() {
  const turnKey = randomUUID(),
    streamId = randomUUID()
  const ctx = { userId: user.id, teamId: team.id, sessionId, turnKey, streamId, locale: 'en-US' }

  const runKey = `${user.id}:${streamId}`

  agentRuns.set(runKey, {
    ...ctx,
    abortController: new AbortController(),
    done: false,
    createdAt: Date.now(),
  } as never)
  try {
    await agentConversations().updateOne(
      { sessionId },
      {
        $set: {
          claudeCodePreviewContext: {
            activeTurnKey: turnKey,
            activeTurnStreamId: streamId,
            activeTurnKind: 'ordinary',
            activeTurnMessageId: randomUUID(),
          },
        },
      },
    )
    const target = await protectedTab(ctx)

    assert.ok(target)
    assert.equal(
      await requestAccess(ctx, target.contextId, 'Retrieve the attendance report.'),
      'waiting',
    )
    const row = await requests().findOne({ runId: streamId })

    assert.ok(row)

    return { id: row._id }
  } finally {
    agentRuns.delete(runKey)
  }
}
// This fixture's only principal is the disposable owner above. No real bearer tokens
// are supplied to the desktop test or stored in files, logs or process arguments.
const api = Bun.serve({
  hostname,
  port: 0,
  async fetch(req) {
    const target = new URL(req.url)

    if (target.hostname !== hostname || req.headers.has('origin'))
      return new Response(null, { status: 403 })
    const path = target.pathname

    if (path === '/probe') {
      if (target.searchParams.has('mode')) mode = target.searchParams.get('mode')!

      return Response.json({
        submissions,
        reports,
        codeChecks,
        leaks,
        teamId: team.id,
        userId: user.id,
        mode,
      })
    }
    if (path === '/ask' && req.method === 'POST') return Response.json(await ask())
    if (!(
      path === '/_workspace/auth/me' ||
      ['website-credentials', 'credential-access'].some((prefix) =>
        path.startsWith(`/_workspace/teams/${team.id}/${prefix}`),
      )
    ))
      return new Response(null, { status: 404 })
    if (marker.test(await req.clone().text()) || marker.test(JSON.stringify([...req.headers])))
      leaks++
    const headers = new Headers(req.headers)

    headers.set('cookie', `ngertiin_session=${token}`)
    const res = await app.fetch(new Request(req, { headers }))

    if (marker.test(await res.clone().text())) leaks++

    return res
  },
})

try {
  if (process.platform === 'darwin') verifyNativeFields(home)
  const flags = [
    '--offline',
    '--locked',
    '--quiet',
    'website::',
    '--',
    '--include-ignored',
    '--test-threads=1',
  ]
  const binary = process.env.NGERTIIN_WEBSITE_PROBE_BIN
  const command = binary
    ? [binary, 'website::', '--include-ignored', '--test-threads=1']
    : ['cargo', 'test', ...flags]
  const child = Bun.spawn(command, {
    cwd: join(import.meta.dir, '../../desktop/src-tauri'),
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
    env: {
      HOME: process.env.HOME,
      PATH: process.env.PATH,
      USERPROFILE: process.env.USERPROFILE,
      WINDIR: process.env.WINDIR,
      SystemRoot: process.env.SystemRoot,
      SystemDrive: process.env.SystemDrive,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
      XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
      XDG_DATA_HOME: process.env.XDG_DATA_HOME,
      XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
      LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
      TMPDIR: home,
      TEMP: home,
      TMP: home,
      NGERTIIN_WEBSITE_PROBE_DIR: home,
      NGERTIIN_WEBSITE_FIXTURE_CA: pem,
      NGERTIIN_PROTECTED_REPORT_URL: url,
      NGERTIIN_WEBSITE_PROBE_API: `http://127.0.0.1:${api.port}`,
    },
  })

  assert.equal(await child.exited, 0)
  assert.equal(leaks, 0)
  assert.ok(!marker.test(JSON.stringify([...localQueues.values()])))
  for (const table of [
    'website_credentials',
    'website_credential_devices',
    'credential_access_requests',
    'website_credential_activity',
    'agent_conversations',
    'agent_messages',
  ]) {
    assert.ok(!marker.test(JSON.stringify(await database.collection(table).find({}).toArray())))
  }
  const report = (await requests().findOne({ status: 'completed' }))?.report

  assert.deepEqual(report, { year: 2026, month: 12, presentDays: 18, absentDays: 2 })
  if (process.argv.includes('--demo-report')) console.log('ACME_REPORT', JSON.stringify(report))
  console.log(
    'PASS native credential store, loopback TLS, real account API, private approvals and no marker leakage',
  )
} finally {
  await api.stop(true)
  await portal.stop(true)
  await close()
  await rm(home, { recursive: true, force: true })
}
