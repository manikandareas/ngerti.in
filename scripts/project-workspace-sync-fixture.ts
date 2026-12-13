import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function prepareSharedAccess() {
  assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
  assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
  const root = resolve('.dev/project-workspace-e2e')
  const ownerToken = (await readFile(resolve(root, 'token'), 'utf8')).trim()
  const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
  const api = 'http://127.0.0.1:8342'
  const request = async (
    token: string,
    path: string,
    body?: unknown,
    method = body === undefined ? 'GET' : 'POST',
  ) => {
    const response = await fetch(
      api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId,
      {
        method,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    )
    const data = response.headers.get('content-type')?.includes('json')
      ? await response.json()
      : null

    if (!data) await response.body?.cancel()

    return { status: response.status, data }
  }
  const ok = async (
    token: string,
    path: string,
    body?: unknown,
    method?: string,
    expected = 200,
  ) => {
    const r = await request(token, path, body, method)

    assert.equal(r.status, expected, path + ': ' + JSON.stringify(r.data).slice(0, 600))

    return r.data
  }
  const ownerResult = await ok(ownerToken, '/auth/me'),
    owner = ownerResult.user ?? ownerResult

  assert.equal(owner.email, 'project-e2e@example.test')
  const { connectDb, closeDb } = await import('../apps/server/src/lib/db')
  const { issueEmailOtpCode } = await import('../apps/server/src/lib/email-otp')
  const { addUserToTeam } = await import('../apps/server/src/lib/identity/team-enrollment')

  await connectDb()
  const signIn = async (email: string) => {
    const code = await issueEmailOtpCode(email)
    const res = await fetch(api + '/auth/email/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code }),
    })

    assert.equal(res.status, 200, 'fixture verified sign-in')

    return res.json()
  }
  const second = await signIn(owner.email)

  assert.equal(second.user.id, owner.id)
  assert.notEqual(second.token, ownerToken)
  const member = await signIn('project-e2e-member-' + randomUUID().slice(0, 8) + '@example.test')

  assert.notEqual(member.user.id, owner.id)
  await addUserToTeam(teamId, member.user.id, 'EDITOR')
  await closeDb()
  await writeFile(resolve(root, 'sync-owner-token'), second.token, { mode: 0o600 })
  await writeFile(resolve(root, 'sync-member-token'), member.token, { mode: 0o600 })
  const eventual = async <T>(fn: () => Promise<T>, done: (v: T) => boolean, timeout = 16000) => {
    const deadline = Date.now() + timeout
    let value: T

    do {
      value = await fn()
      if (done(value)) return value
      await Bun.sleep(150)
    } while (Date.now() < deadline)
    throw new Error('Timed out: ' + JSON.stringify(value!).slice(0, 400))
  }
  const follow = async (token: string) => {
    const controller = new AbortController()
    const response = await fetch(api + '/teams/' + teamId + '/agent-changes', {
      headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' },
      signal: controller.signal,
    })

    assert.equal(response.status, 200)
    const events: Record<string, unknown>[] = []
    let ready = false,
      ended = false
    const pump = (async () => {
      const reader = response.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      try {
        while (true) {
          const { value, done } = await reader.read()

          if (done) break
          buffer += decoder.decode(value, { stream: true })
          for (let i = buffer.indexOf('\n\n'); i >= 0; i = buffer.indexOf('\n\n')) {
            const frame = buffer.slice(0, i)

            buffer = buffer.slice(i + 2)
            if (frame.startsWith(': ready')) ready = true
            const data = frame.split('\n').find((line) => line.startsWith('data: '))

            if (data) events.push(JSON.parse(data.slice(6)))
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) throw error
      } finally {
        ended = true
        await reader.cancel().catch(() => {})
      }
    })()

    await eventual(
      async () => ready,
      (x) => x,
    )

    return {
      events,
      ended: () => ended,
      stop: async () => {
        controller.abort()
        await pump
      },
    }
  }

  return { root, ownerToken, teamId, request, ok, owner, second, member, eventual, follow }
}
