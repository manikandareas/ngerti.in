import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

const api = 'http://127.0.0.1:8342'

type ResponseOptions = {
  readText?: boolean
  waitForAttachments?: boolean
  timeoutMs?: number
}

/** Requests to the isolated workspace fixture, including its team scope. */
export function fixtureApi(token: string, teamId: string, options: ResponseOptions = {}) {
  async function request(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
    const url = api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + encodeURIComponent(teamId)

    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, {
        method,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(options.timeoutMs ? {signal: AbortSignal.timeout(options.timeoutMs)} : {}),
      })
      const { status } = response

      if (!response.headers.get('content-type')?.includes('json')) {
        if (options.readText) return { status, data: await response.text() }
        await response.body?.cancel()

        return { status, data: null }
      }
      const data = await response.json()

      if (!options.waitForAttachments || status !== 202 || method !== 'POST' || !path.endsWith('/attachment'))
        return { status, data }
      if (attempt >= 150) throw new Error('The fixture attachment did not finish within a minute.')
      await sleep(400)
    }
  }

  async function ok(path: string, body?: unknown, method?: string, expected = 200) {
    const result = await request(path, body, method)

    assert.equal(result.status, expected, path + ': ' + JSON.stringify(result.data).slice(0, 1500))

    return result.data
  }

  return { request, ok }
}
