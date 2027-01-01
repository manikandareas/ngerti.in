import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { workspaceClient } from './workspace-client'

test('Voice input forwards the selected team’s recording as multipart', async () => {
  const path = '/teams/0123456789abcdef01234567/voice-transcriptions'
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async (request) => {
      expect(new URL(request.url).pathname).toBe(path)
      expect(request.method).toBe('POST')
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      expect(await request.clone().text()).toContain('Content-Type: audio/webm')
      const form = await request.formData()

      expect(form.get('prompt')).toBe('Project terminology')
      const audio = form.get('file') as File

      expect(audio.name).toBe('dictation.webm')
      expect([...new Uint8Array(await audio.arrayBuffer())]).toEqual([17, 34])

      return Response.json({ text: 'Hello', language: 'english' })
    }),
  )
  const form = new FormData()

  form.set('file', new Blob([Uint8Array.of(17, 34)], { type: 'audio/webm' }), 'dictation.webm')
  form.set('prompt', 'Project terminology')
  const response = await app.request(`/_workspace${path}`, {
    method: 'POST',
    headers: { cookie: 'ngertiin_session=fixture-session', 'x-ngertiin-client': 'workspace' },
    body: form,
  })

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ text: 'Hello', language: 'english' })
})

test('Files forwards only scoped runtime and same-origin download requests', async () => {
  const team = '/teams/0123456789abcdef01234567'
  const runtime = `${team}/agent-runtimes/local_member_device_codex/files`
  const group = 'a'.repeat(24)
  const file = 'b'.repeat(24)
  const paths = [
    `${team}/file-transfers/${group}/download`,
    `/agent-sessions/task-1${team}/file-transfers/${group}/download`,
    `/agent/conversations/channel-1/attachments/${group}`,
  ]
  const session = { cookie: 'ngertiin_session=fixture-session', 'sec-fetch-site': 'same-origin' }
  let dispatches = 0
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async (request) => {
      dispatches++
      const url = new URL(request.url)

      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      if (paths.includes(url.pathname)) {
        if (url.searchParams.get('mode') === 'zip') {
          expect(request.headers.get('x-atlas-file-bytes')).toBe('zip')

          return new Response(null, { headers: { 'content-type': 'application/zip' } })
        }
        expect(url.searchParams.get('fileId')).toBe(file)
        expect(request.headers.get('x-atlas-file-bytes')).toBe('1')
        expect(request.headers.get('range')).toBe('bytes=1-2')

        return new Response(Uint8Array.of(2, 3), {
          status: 206,
          headers: { 'content-range': 'bytes 1-2/5', 'content-security-policy': 'sandbox' },
        })
      }
      expect(url.pathname.startsWith(runtime)).toBe(true)
      expect(request.headers.has('x-atlas-file-bytes')).toBe(false)
      const input =
        request.method === 'POST' ? await request.json() : Object.fromEntries(url.searchParams)

      expect(input).toEqual({ sessionId: 'task-1', path: '/workspace/report & notes.txt' })

      return Response.json({ ok: true })
    }),
  )
  const query = new URLSearchParams({ sessionId: 'task-1', path: '/workspace/report & notes.txt' })

  for (const path of [runtime, `${runtime}/content`]) {
    expect(
      (
        await app.request(`/_workspace${path}?${query}`, {
          headers: { ...session, 'x-ngertiin-client': 'workspace' },
        })
      ).status,
    ).toBe(200)
  }
  expect(
    (
      await app.request(`/_workspace${runtime}/transfer`, {
        method: 'POST',
        headers: {
          ...session,
          'x-ngertiin-client': 'workspace',
          'content-type': 'application/json',
        },
        body: JSON.stringify(Object.fromEntries(query)),
      })
    ).status,
  ).toBe(200)

  for (const path of paths) {
    const url = `/_workspace/file-bytes${path}?fileId=${file}`

    expect((await app.request(url)).status).toBe(401)
    expect(
      (await app.request(url, { headers: { ...session, 'sec-fetch-site': 'same-site' } })).status,
    ).toBe(403)
    const response = await app.request(url, { headers: { ...session, range: 'bytes=1-2' } })

    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 1-2/5')
    expect(response.headers.get('content-security-policy')).toBe('sandbox')
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([2, 3])
  }
  const zip = await app.request(`/_workspace/file-bytes${paths[0]}?mode=zip`, { headers: session })

  expect(zip.headers.get('content-type')).toBe('application/zip')
  expect((await app.request(`/_workspace/file-bytes${runtime}`, { headers: session })).status).toBe(
    404,
  )
  expect(
    (
      await app.request(`/_workspace${runtime}/import`, {
        method: 'POST',
        headers: { ...session, 'x-ngertiin-client': 'workspace' },
      })
    ).status,
  ).toBe(404)
  expect(dispatches).toBe(7)
})

test('the workspace no longer forwards direct personal OAuth requests', async () => {
  const team = '/teams/0123456789abcdef01234567'
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async () => new Response(null, { status: 204 })),
  )
  const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' }

  for (const [method, path] of [
    ['GET', '/personal-credentials'],
    ['POST', '/personal-credentials/github/start'],
    ['POST', '/personal-credentials/linear/complete'],
    ['DELETE', '/personal-credentials/google-calendar'],
    ['GET', `${team}/google-oauth-client`],
    ['PUT', `${team}/google-oauth-client`],
    ['DELETE', `${team}/google-oauth-client`],
  ]) {
    expect((await app.request(`/_workspace${path}`, { method, headers })).status).toBe(404)
  }
})

test('workspace forwards signed-in Team settings, preferences, usage, and workspace tool routes', async () => {
  const team = '/teams/0123456789abcdef01234567'
  const invitation = 'a'.repeat(24)
  const calls: string[] = []
  const expected = [
    `GET ${team}/usage/query?groupBy=model`,
    `GET /agent/goals?teamId=${team.split('/').at(-1)}`,
    `GET ${team}/runtime-fallbacks`,
    `POST ${team}/agent-runtimes/local-owner/models/refresh`,
    `PUT ${team}/runtime-fallbacks/local_owner_device_codex`,
    `GET ${team}/favorites`,
    `PUT ${team}/favorites`,
    `POST ${team}/invitations/${invitation}/resend`,
    `PUT ${team}/avatar`,
    `DELETE ${team}/avatar`,
    `GET ${team}/composio-connectors`,
    `GET ${team}/composio-connectors/catalog`,
    `POST ${team}/composio-connectors`,
    `POST ${team}/composio-connectors/${invitation}/refresh`,
    `DELETE ${team}/composio-connectors/${invitation}`,
    `POST ${team}/composio-connectors/custom`,
    'GET /agent/bot-imports/export-skill',
    'POST /agent/bot-imports/preview',
    `GET /agent/bot-imports/${'a'.repeat(64)}`,
    `POST /agent/bot-imports/${'a'.repeat(64)}/apply`,
    `DELETE /agent/bot-imports/${'a'.repeat(64)}/stage`,
    `POST ${team}/knowledge/search`,
    `POST ${team}/knowledge/contributions`,
    `POST ${team}/knowledge/issues`,
  ]
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async (request) => {
      const url = new URL(request.url)

      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      calls.push(`${request.method} ${url.pathname}${url.search}`)
      if (request.method === 'PUT' && url.pathname.endsWith('/avatar')) {
        expect(request.headers.get('content-type')).toBe('application/octet-stream')
        expect([...new Uint8Array(await request.arrayBuffer())]).toEqual([8, 254])
      }

      return new Response(null, { status: 204 })
    }),
  )

  for (const entry of expected) {
    const [method, path] = entry.split(' ')
    const upload = entry === `PUT ${team}/avatar`
    const response = await app.request(`/_workspace${path}`, {
      method,
      headers: {
        'x-ngertiin-client': 'workspace',
        cookie: 'ngertiin_session=fixture-session',
        ...(upload && { 'content-type': 'application/octet-stream' }),
      },
      body: upload ? Uint8Array.of(8, 254) : undefined,
    })

    expect(response.status).toBe(204)
  }
  expect(calls).toEqual(expected)
  for (const path of ['agent-stats', 'home-layout', 'dashboards', 'designs', 'architecture-diagrams', 'monitoring/overview', 'github-installations', 'gitlab-bindings/namespaces', 'slack-installations']) {
    const response = await app.request(`/_workspace${team}/${path}`, {
      headers: { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' },
    })

    expect(response.status).toBe(404)
  }

})

test('workspace forwards Task transcript imports under the signed-in scope', async () => {
  const route = '/agent/conversations/task-copy/transcript'
  const teamId = '0123456789abcdef01234567'
  const body = {
    import: true,
    baseIndex: 3,
    messages: [{ id: 'm4', role: 'assistant', parts: [] }],
  }
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async (request) => {
      expect(new URL(request.url).pathname).toBe(route)
      expect(new URL(request.url).searchParams.get('teamId')).toBe(teamId)
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      expect(await request.json()).toEqual(body)

      return Response.json({ ok: true })
    }),
  )

  expect(
    (
      await app.request(`/_workspace${route}?teamId=${teamId}`, {
        method: 'PUT',
        headers: {
          'x-ngertiin-client': 'workspace',
          'content-type': 'application/json',
          cookie: 'ngertiin_session=fixture-session',
        },
        body: JSON.stringify(body),
      })
    ).status,
  ).toBe(200)
})

test('workspace ZIP export retains streaming download headers behind same-origin account scope', async () => {
  const app = new Hono().route(
    '/_workspace',
    workspaceClient((request) => {
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      expect(request.headers.get('x-migration-account')).toBe('user')

      return new Response('zip', {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Length': '3',
          'Content-Disposition': 'attachment; filename="ngertiin-team.zip"',
          'Set-Cookie': 'remote=do-not-forward',
        },
      })
    }),
  )
  const path = '/_workspace/teams/0123456789abcdef01234567/migration/export'
  const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' }

  expect((await app.request(path, { method: 'POST', headers })).status).toBe(400)
  expect(
    (
      await app.request(path, {
        method: 'POST',
        headers: {
          ...headers,
          'x-migration-account': 'user',
          'sec-fetch-site': 'cross-site',
        },
      })
    ).status,
  ).toBe(403)
  const response = await app.request(path, {
    method: 'POST',
    headers: {
      ...headers,
      'x-migration-account': 'user',
      'sec-fetch-site': 'same-origin',
    },
  })

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Disposition')).toContain('ngertiin-team.zip')
  expect(response.headers.get('Content-Length')).toBe('3')
  expect(response.headers.has('Set-Cookie')).toBe(false)
  expect(await response.text()).toBe('zip')
})

test.each([
  'asana-accounts',
  'gitlab-bindings',
  'jira-sites',
  'linear-workspaces',
  'plaud-accounts',
  'sentry-accounts',
  'trello-integrations',
])(
  'workspace denies retired %s authorization and credential routes',
  async (collection) => {
    const team = '/teams/0123456789abcdef01234567'
    const state = 'a'.repeat(48)
    const binding = 'b'.repeat(24)
    const path = `${team}/${collection}`
    const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' }
    const app = new Hono().route(
      '/_workspace',
      workspaceClient((request) => {
        throw new Error(`Retired route forwarded: ${request.url}`)
      }),
    )

    for (const [method, endpoint] of [
      ['GET', path],
      ['POST', `${path}/start-oauth`],
      ['DELETE', `${path}/start-oauth/${state}`],
      ['POST', `${team}/connector-oauth/${state}/complete`],
      ['DELETE', `${path}/${binding}`],
    ]) {
      expect((await app.request(`/_workspace${endpoint}`, { method, headers })).status).toBe(404)
    }
    expect(
      (await app.request(`/_workspace${path}/${binding}/credentials`, { headers })).status,
    ).toBe(404)
  },
)

test('workspace refuses legacy connector credential paths', async () => {
  const team = '/teams/0123456789abcdef01234567'
  const app = new Hono().route('/_workspace', workspaceClient(() => {
    throw new Error('retired route was forwarded')
  }))

  for (const path of [`${team}/github-installations/42/access`, `${team}/aws-accounts/42/credentials`]) {
    const response = await app.request(`/_workspace${path}`, { headers: { 'x-ngertiin-client': 'workspace' } })

    expect(response.status).toBe(404)
  }
})

test('workspace skill uploads preserve personal scope and the multipart file', async () => {
  const teamId = '0123456789abcdef01234567'
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async (request) => {
      const url = new URL(request.url)

      expect(url.pathname).toBe(`/teams/${teamId}/skills/object`)
      expect(url.searchParams.get('scope')).toBe('personal')
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      const form = await request.formData()

      expect(form.get('key')).toBe('skills/fixture/SKILL.md')
      expect(await (form.get('file') as File).text()).toBe('Fixture skill')

      return Response.json({ ok: true }, { status: 201 })
    }),
  )
  const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' }
  const form = new FormData()

  form.set('key', 'skills/fixture/SKILL.md')
  form.set('file', new File(['Fixture skill'], 'SKILL.md', { type: 'text/markdown' }))

  expect(
    (
      await app.request(`/_workspace/teams/${teamId}/skills/object?scope=personal`, {
        method: 'POST',
        headers,
        body: form,
      })
    ).status,
  ).toBe(201)
  expect(
    (await app.request(`/_workspace/internal/claude-code-runtime-skills/${teamId}`, { headers }))
      .status,
  ).toBe(404)
})

test('workspace avatar uploads preserve signed-in image bytes', async () => {
  const path = '/agent/conversations/fixture-session/avatar/image'
  const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async (request) => {
      expect(new URL(request.url).pathname).toBe(path)
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      expect(request.headers.get('content-type')).toBe('application/octet-stream')
      expect(new Uint8Array(await request.arrayBuffer())).toEqual(image)

      return Response.json({ avatar: '/avatars/fixture.webp' })
    }),
  )
  const response = await app.request(`/_workspace${path}`, {
    method: 'PUT',
    headers: {
      'x-ngertiin-client': 'workspace',
      cookie: 'ngertiin_session=fixture-session',
      'content-type': 'application/octet-stream',
    },
    body: image,
  })

  expect(response.status).toBe(200)
})

test('workspace routes personal profile and signed-in devices through the active account', async () => {
  const calls: string[] = []
  const app = new Hono().route('/_workspace', workspaceClient(async (request) => {
    expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
    const path = new URL(request.url).pathname

    calls.push(`${request.method} ${path}`)
    if (request.method === 'PUT')
      expect(new Uint8Array(await request.arrayBuffer())).toEqual(new Uint8Array([8, 254]))

    return Response.json({ ok: true })
  }))
  const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' }
  const routes = [
    ['PATCH', '/auth/me'],
    ['PUT', '/auth/me/avatar'],
    ['DELETE', '/auth/me/avatar'],
    ['GET', '/auth/sessions'],
    ['DELETE', '/auth/sessions/0123456789abcdef01234567'],
    ['DELETE', '/auth/sessions'],
  ] as const

  for (const [method, path] of routes) {
    const body = method === 'PUT' ? new Uint8Array([8, 254]) : undefined
    const response = await app.request(`/_workspace${path}`, { method, headers, body })

    expect(response.status).toBe(200)
  }
  expect(calls).toEqual(routes.map(([method, path]) => `${method} ${path}`))
})

test('renderer computer selection uses user routes without exposing device transport', async () => {
  const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' }
  const forwarded: string[] = []
  const app = new Hono().route(
    '/_workspace',
    workspaceClient((request) => {
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      forwarded.push(`${request.method} ${new URL(request.url).pathname}`)

      return Response.json({ ok: true })
    }),
  )

  expect((await app.request('/_workspace/agent/devices', { headers })).status).toBe(200)
  expect(
    (
      await app.request('/_workspace/agent/devices/join-tokens', {
        method: 'POST',
        headers,
      })
    ).status,
  ).toBe(200)
  expect(
    (await app.request('/_workspace/desktop-ssh-join', { method: 'POST', headers })).status,
  ).toBe(404)
  expect(
    (await app.request('/_workspace/desktop-local-runtime', { method: 'POST', headers })).status,
  ).toBe(404)
  expect(
    (
      await app.request('/_workspace/agent/devices/device-1/runtime-activity?limit=20', {
        headers,
      })
    ).status,
  ).toBe(200)
  expect(
    (
      await app.request(
        '/_workspace/agent/devices/device-1/audit?includeUnfinished=true&limit=20',
        {
          headers,
        },
      )
    ).status,
  ).toBe(200)
  expect(
    (
      await app.request('/_workspace/agent/conversations/bot-1/credentials', {
        method: 'PATCH',
        headers,
      })
    ).status,
  ).toBe(200)
  expect(
    (await app.request('/_workspace/agent/devices/device-1/share', { method: 'PUT', headers }))
      .status,
  ).toBe(200)
  expect(
    (await app.request('/_workspace/agent/devices/device-1/runtime-tunnel', { headers })).status,
  ).toBe(404)
  expect((await app.request('/_workspace/agent/devices', { method: 'PUT', headers })).status).toBe(
    404,
  )
  expect(forwarded).toEqual([
    'GET /agent/devices',
    'POST /agent/devices/join-tokens',
    'GET /agent/devices/device-1/runtime-activity',
    'GET /agent/devices/device-1/audit',
    'PATCH /agent/conversations/bot-1/credentials',
    'PUT /agent/devices/device-1/share',
  ])
})

test('the workspace forwards Box controls under the user session and leaves the device tunnel private', async () => {
  const teamId = '0123456789abcdef01234567'
  const accountId = 'fedcba9876543210fedcba98'
  const team = `/teams/${teamId}`
  const device = '/agent/devices/fixture-box'
  const boxes = `${device}/box`
  const computer = `${team}/computers/fixture-box`
  const instabox = `${team}/instabox-accounts`
  const headers = {
    'x-ngertiin-client': 'workspace',
    cookie: 'ngertiin_session=fixture-session',
    'content-type': 'application/json',
  }
  const forwarded: unknown[] = []
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async (request) => {
      const url = new URL(request.url)

      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      forwarded.push([
        request.method,
        `${url.pathname}${url.search}`,
        request.body ? await request.json() : undefined,
      ])

      return new Response(null, { status: 204 })
    }),
  )
  const actions = [
    ['POST', '/agent/devices/boxes', { teamId, instaboxAccountId: accountId, vcpus: 4 }],
    ['POST', `${boxes}/pause?teamId=${teamId}`],
    ['POST', `${boxes}/resume?teamId=${teamId}`],
    ['DELETE', `${boxes}?teamId=${teamId}`],
    ['GET', `${team}/box-usage`],
    ['GET', `${team}/box-usage/history?range=7d`],
    ['GET', instabox],
    ['POST', instabox, { label: 'Fixture', apiKey: 'fixture-key' }],
    ['GET', `${instabox}/${accountId}`],
    ['DELETE', `${instabox}/${accountId}`],
    ['POST', `${computer}/app-update`],
    ['PUT', `${computer}/auto-install`, { enabled: false }],
    ['POST', `${computer}/clear-caches`],
    ['POST', `${team}/runtime-desktop/runtime/local-fixture`],
    ['POST', `${team}/runtime-desktop/task-1`],
    ['POST', `${team}/agent-runtimes/runtime-1/update`],
    ['GET', `${team}/agent-runtimes/quota`],
    ['GET', `${team}/agent-runtimes/quota/history?range=7d`],
    ['GET', '/agent/devices/share-approvals/mine?sessionId=task-1'],
  ] as const

  for (const [method, path, body] of actions) {
    const response = await app.request(`/_workspace${path}`, {
      method,
      headers,
      body: JSON.stringify(body),
    })

    expect(response.status, `${method} ${path}`).toBe(204)
  }
  expect((await app.request(`/_workspace${device}/runtime-tunnel`, { headers })).status).toBe(404)
  expect(
    (await app.request(`/_workspace${instabox}/${accountId}/credentials`, { headers })).status,
  ).toBe(404)
  expect(forwarded).toEqual(actions.map(([method, path, body]) => [method, path, body]))
})

test('the workspace forwards Routine controls to the authenticated trigger API', async () => {
  const trigger = '/agent/triggers/0123456789abcdef01234567'
  const headers = {
    'x-ngertiin-client': 'workspace',
    cookie: 'ngertiin_session=fixture-session',
  }
  const handles: string[] = []
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async (request) => {
      const url = new URL(request.url)

      handles.push(url.pathname)
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      expect(url.searchParams.get('teamId')).toBe('0123456789abcdef01234567')
      if (request.method === 'PATCH') expect(await request.json()).toEqual({ enabled: false })

      return Response.json({ ok: true })
    }),
  )
  const scope = '?teamId=0123456789abcdef01234567'

  expect((await app.request(`/_workspace/agent/triggers${scope}`, { headers })).status).toBe(200)
  expect((await app.request(`/_workspace${trigger}${scope}`, { headers })).status).toBe(200)
  expect(
    (
      await app.request(`/_workspace${trigger}${scope}`, {
        method: 'PATCH',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      })
    ).status,
  ).toBe(200)
  expect(
    (await app.request(`/_workspace${trigger}${scope}`, { method: 'DELETE', headers })).status,
  ).toBe(200)
  expect(
    (await app.request(`/_workspace${trigger}/test-fire${scope}`, { method: 'POST', headers }))
      .status,
  ).toBe(200)
  const watches = `${trigger}/proactive/watches`
  const watch = `${watches}/0123456789abcdef01234567`
  const actions = [
    ['GET', watches],
    ['POST', `${watch}/confirm`],
    ['DELETE', watch],
    ['POST', `${trigger}/proactive/not-urgent`],
  ] as const

  for (const [method, path] of actions)
    expect((await app.request(`/_workspace${path}${scope}`, { method, headers })).status).toBe(200)
  for (const [method, path] of [
    ['POST', watches],
    ['DELETE', watches],
    ['GET', watch],
    ['POST', `${watches}/unknown/confirm`],
  ] as const)
    expect((await app.request(`/_workspace${path}${scope}`, { method, headers })).status).toBe(404)
  expect(handles).toEqual([
    '/agent/triggers',
    trigger,
    trigger,
    trigger,
    `${trigger}/test-fire`,
    ...actions.map(([, path]) => path),
  ])
})

test('conversation changes stream through the authenticated workspace transport', async () => {
  const teamId = '0123456789abcdef01234567'
  let cancelled = false
  const app = new Hono().route(
    '/_workspace',
    workspaceClient((request) => {
      expect(new URL(request.url).pathname).toBe(`/teams/${teamId}/agent-changes`)
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      expect(request.headers.get('accept')).toBe('text/event-stream')
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"sessionId":"chat-1"}\n\n'))
        },
        cancel() {
          cancelled = true
        },
      })

      return new Response(body, {
        headers: { 'content-type': 'text/event-stream' },
      })
    }),
  )
  const headers = {
    'x-ngertiin-client': 'workspace',
    cookie: 'ngertiin_session=fixture-session',
    accept: 'text/event-stream',
  }
  const events = await app.request(`/_workspace/teams/${teamId}/agent-changes`, { headers })

  expect(events.headers.get('x-accel-buffering')).toBe('no')
  const reader = events.body!.getReader()

  expect(new TextDecoder().decode((await reader.read()).value)).toBe(
    'data: {"sessionId":"chat-1"}\n\n',
  )
  await reader.cancel()
  expect(cancelled).toBe(true)
  const tools = await app.request('/_workspace/agent-sessions/chat-1/mcp-tools', { headers })

  expect(tools.status).toBe(404)
})

test('signed-in clients can stop a linked run using the current work id', async () => {
  const path = '/_workspace/agent/conversations/fixture-session/work'
  const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' }
  const app = new Hono().route(
    '/_workspace',
    workspaceClient((request) => {
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')

      return Response.json({ ok: true })
    }),
  )
  const url = `${path}/${'b'.repeat(64)}/stop`

  expect((await app.request(url, { headers, method: 'POST' })).status).toBe(200)
  expect((await app.request(url, { headers })).status).toBe(404)
  expect((await app.request(`${path}/wrong/stop`, { headers, method: 'POST' })).status).toBe(404)
})

test('the workspace forwards queue reads and sender takebacks to the conversation routes', async () => {
  const path = '/agent/conversations/fixture-session/queue'
  const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' }
  const requests: string[] = []
  const app = new Hono().route(
    '/_workspace',
    workspaceClient((request) => {
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      requests.push(`${request.method} ${new URL(request.url).pathname}`)

      return Response.json({ ok: true })
    }),
  )

  expect((await app.request(`/_workspace${path}`, { headers })).status).toBe(200)
  expect(
    (await app.request(`/_workspace${path}/message-2`, { headers, method: 'DELETE' })).status,
  ).toBe(200)
  expect(
    (await app.request(`/_workspace${path}/message-2`, { headers, method: 'POST' })).status,
  ).toBe(404)
  expect(requests).toEqual([`GET ${path}`, `DELETE ${path}/message-2`])
})

test('the renderer can establish a cookie session without receiving its bearer token', async () => {
  const requests: Request[] = []
  const app = new Hono().route(
    '/_workspace',
    workspaceClient((request) => {
      requests.push(request)
      if (new URL(request.url).pathname === '/auth/email/verify-code') {
        return Response.json({ token: 'fixture-token', user: { id: 'member' } })
      }

      return Response.json({ teams: [] })
    }),
  )
  const headers = { 'x-ngertiin-client': 'workspace', 'sec-fetch-site': 'same-origin' }
  const signIn = await app.request('https://workspace.test/_workspace/auth/email/verify-code', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'member@example.test', code: '000000' }),
  })

  expect(await signIn.json()).toEqual({ id: 'member' })
  const cookie = signIn.headers.get('set-cookie')!

  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/_workspace']) {
    expect(cookie).toContain(flag)
  }
  expect(signIn.headers.get('cache-control')).toBe('no-store')

  const teams = await app.request('/_workspace/teams', {
    headers: { ...headers, cookie: cookie.split(';')[0]!, authorization: 'Bearer ignored' },
  })

  expect(await teams.json()).toEqual({ teams: [] })
  expect(requests[1]?.headers.get('authorization')).toBe('Bearer fixture-token')
  expect(requests[1]?.headers.has('cookie')).toBe(false)
  expect(
    (
      await app.request('/_workspace/teams', {
        headers: { ...headers, 'sec-fetch-site': 'same-site' },
      })
    ).status,
  ).toBe(403)
  expect((await app.request('/_workspace/teams')).status).toBe(403)
  expect((await app.request('/_workspace/admin', { headers })).status).toBe(404)
  expect(
    (
      await app.request('/_workspace/auth/native/session/redeem', {
        method: 'POST',
        headers,
      })
    ).status,
  ).toBe(404)
  expect(requests).toHaveLength(2)
})

test('only a native return can exchange the desktop login code for a workspace cookie', async () => {
  const requests: Request[] = []
  const app = new Hono().route(
    '/_workspace',
    workspaceClient((request) => {
      requests.push(request)

      return Response.json({ token: 'fixture-token', user: { id: 'member' } })
    }),
  )
  const exchange = (extra: Record<string, string>) =>
    app.request('https://workspace.test/_workspace/auth/native/session/redeem', {
      method: 'POST',
      body: '{}',
      headers: {
        'content-type': 'application/json',
        'x-ngertiin-client': 'desktop-login',
        ...extra,
      },
    })

  for (const extra of [
    { 'sec-fetch-site': 'same-origin' },
    { origin: 'https://workspace.test' },
    { referer: 'https://workspace.test/' },
    { 'content-type': 'text/plain' },
  ] as Record<string, string>[]) {
    expect((await exchange(extra)).status).toBe(403)
  }
  expect(requests).toHaveLength(0)
  const response = await exchange({})

  expect(await response.json()).toEqual({ id: 'member' })
  expect(response.headers.get('set-cookie')).toContain('HttpOnly')
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(requests).toHaveLength(1)
  expect(new URL(requests[0]!.url).pathname).toBe('/auth/native/session/redeem')
  expect(requests[0]!.headers.has('x-ngertiin-client')).toBe(false)
})

test('account switching keeps both verified sessions and ends the selected sessions at sign-out', async () => {
  const accounts = new Map<string, string>()
  const cookies = new Map<string, string>()
  const app = new Hono().route('/_workspace', workspaceClient(async (request) => {
    const path = new URL(request.url).pathname

    if (path === '/auth/email/verify-code') {
      const { id } = (await request.json()) as { id: string }
      const token = `fixture-${id}`

      accounts.set(token, id)

      return Response.json({ user: { id }, token })
    }
    const token = request.headers.get('authorization')?.slice('Bearer '.length) ?? ''
    const id = accounts.get(token)

    if (!id) return new Response(null, { status: 401 })
    if (path === '/auth/sessions/current') {
      accounts.delete(token)

      return new Response(null, { status: 204 })
    }

    return Response.json({ id })
  }))
  const call = async (path: string, method = 'GET', body?: object) => {
    const response = await app.request(`https://workspace.test/_workspace${path}`, {
      method,
      headers: {
        'x-ngertiin-client': 'workspace',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
        cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

    for (const set of response.headers.getSetCookie()) {
      const [pair] = set.split(';')
      const [name, value] = pair!.split('=')

      if (value) cookies.set(name!, value)
      else cookies.delete(name!)
    }

    return response
  }

  expect(await (await call('/auth/email/verify-code', 'POST', { id: 'owner' })).json()).toEqual({ id: 'owner' })
  cookies.delete('ngertiin_account_owner') // The cookie from an earlier build.
  expect(await (await call('/auth/email/verify-code', 'POST', { id: 'editor' })).json()).toEqual({ id: 'editor' })
  expect(await (await call('/auth/accounts')).json()).toEqual([
    { userInfo: { id: 'editor' }, active: true },
    { userInfo: { id: 'owner' }, active: false },
  ])
  expect(await (await call('/auth/accounts/missing', 'POST')).json()).toBe('signInAgain')
  expect(await (await call('/auth/me')).json()).toEqual({ id: 'editor' })
  expect(await (await call('/auth/accounts/owner', 'POST')).json()).toBe('switched')
  expect(await (await call('/auth/me')).json()).toEqual({ id: 'owner' })
  expect((await call('/auth/sessions/current', 'DELETE')).status).toBe(204)
  expect(accounts.has('fixture-owner')).toBe(false)
  expect(await (await call('/auth/accounts')).json()).toEqual([
    { userInfo: { id: 'editor' }, active: false },
  ])
  expect(await (await call('/auth/accounts/editor', 'POST')).json()).toBe('switched')
  expect((await call('/auth/accounts', 'DELETE')).status).toBe(204)
  expect(accounts.size).toBe(0)
  expect(cookies.size).toBe(0)
})

test('AI Providers requests reach the backend through the workspace client', async () => {
  const team = '/teams/0123456789abcdef01234567'
  const item = `${team}/providers/3f2b8c1e-7d4a-4b9e-9c1f-2a6d5e8b0c47`
  const calls: [string, string][] = [
    ['GET', `${team}/providers`],
    ['POST', `${team}/providers`],
    ['GET', item],
    ['PATCH', item],
    ['DELETE', item],
    ['PUT', `${item}/access`],
    ['GET', `${item}/audit`],
  ]
  const forwarded: string[] = []
  const app = new Hono().route(
    '/_workspace',
    workspaceClient((request) => {
      forwarded.push(`${request.method} ${new URL(request.url).pathname}`)

      return Response.json({})
    }),
  )

  for (const [method, path] of calls) {
    const response = await app.request(`/_workspace${path}`, {
      method,
      headers: {
        cookie: 'ngertiin_session=fixture-session',
        'x-ngertiin-client': 'workspace',
        ...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
      },
      ...(method === 'GET' ? {} : { body: '{}' }),
    })

    expect(`${method} ${path} ${response.status}`).toBe(`${method} ${path} 200`)
  }
  expect(forwarded).toEqual(calls.map(([method, path]) => `${method} ${path}`))
})

test('the signed-in workspace forwards only the supported private briefing operations', async () => {
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(async (request) => {
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')

      return Response.json({ ok: true })
    }),
  )
  const message = '/messages/private-chat/briefing-00000000-0000-4000-8000-000000000001'
  const send = (method: string, action: string) =>
    app.request('/_workspace/agent/proactive' + action, {
      method,
      headers: { cookie: 'ngertiin_session=fixture-session', 'x-ngertiin-client': 'workspace' },
    })

  for (const [method, path] of [
    ['GET', ''],
    ['PATCH', ''],
    ['POST', '/introduction'],
    ['GET', message],
    ['POST', message],
  ] as const)
    expect((await send(method, path)).status).toBe(200)
  expect((await send('POST', '/publish')).status).toBe(404)
  expect((await send('DELETE', message)).status).toBe(404)
})

test('native account security uses the workspace cookie and never accepts browser requests', async () => {
  const seen: string[] = []
  const app = new Hono().route(
    '/_workspace',
    workspaceClient((request) => {
      expect(request.headers.get('authorization')).toBe('Bearer fixture-session')
      seen.push(new URL(request.url).pathname)

      return Response.json({ ok: true })
    }),
  )
  const native = { 'x-ngertiin-client': 'workspace', 'content-type': 'application/json' }
  const headers = { ...native, cookie: 'ngertiin_session=fixture-session' }
  const routes = [
    ['GET', '/auth/mfa'],
    ['POST', '/auth/mfa/totp/setup'],
    ['POST', '/auth/mfa/totp/confirm'],
    ['POST', '/auth/mfa/disable'],
    ['POST', '/auth/mfa/recovery-codes'],
    ['POST', '/auth/mfa/reauth'],
    ['POST', '/auth/mfa/passkeys/options'],
    ['POST', '/auth/mfa/passkeys'],
    ['DELETE', '/auth/mfa/passkeys/test-key_1'],
  ] as const

  for (const [method, path] of routes) {
    const url = '/_workspace' + path
    const call = (h: Record<string, string>) => app.request(url, { method, headers: h })

    expect((await call(native)).status).toBe(401)
    expect((await call({ ...headers, origin: 'https://localhost' })).status).toBe(403)
    expect((await call({ ...headers, 'sec-fetch-site': 'same-origin' })).status).toBe(403)
    if (method !== 'GET')
      expect((await call({ ...headers, 'content-type': 'text/plain' })).status).toBe(403)
    const result = await call(headers)

    expect(result.status).toBe(200)
    expect(result.headers.get('cache-control')).toBe('no-store')
  }
  for (const path of ['/auth/mfa/desktop', '/auth/mfa/other', '/auth/mfa/passkeys/evil/id']) {
    expect((await app.request('/_workspace' + path, { method: 'POST', headers })).status).toBe(404)
  }
  expect(seen).toEqual(routes.map(([, path]) => path))
})

test('the workspace forwards only a native approval POST with the complete ID', async () => {
  const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=fixture-session' }
  const app = new Hono().route(
    '/_workspace',
    workspaceClient(() => Response.json({ ok: true })),
  )
  const root = '/_workspace/agent/conversations/task/permissions/'
  const id = crypto.randomUUID()
  const path = `${root}ngertiin-${id}`

  expect((await app.request(path, { method: 'POST', headers })).status).toBe(200)
  expect((await app.request(path, { headers })).status).toBe(404)
  const scoped = `/_workspace/agent/conversations/chat/agents/bot/permissions/ngertiin-${id}`

  expect((await app.request(scoped, { headers })).status).toBe(200)
  expect((await app.request(scoped, { method: 'POST', headers })).status).toBe(200)
  expect((await app.request(`${scoped}0`, { headers })).status).toBe(404)
  const lookup = '/_workspace/agent/conversations/chat/agents/bot/permissions/live-control'

  expect((await app.request(lookup, { headers })).status).toBe(200)
  expect((await app.request(lookup, { method: 'POST', headers })).status).toBe(404)
  for (const rejected of [`${root}${id}`, `${path}0`, `${root}ngertiin-incomplete`]) {
    expect((await app.request(rejected, { method: 'POST', headers })).status).toBe(404)
  }
})
