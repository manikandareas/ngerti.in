import { fixtureApi } from './project-workspace-fixture-api'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

type CommandResult = {
  ok: boolean
  error?: string
  state?: { execution?: { state: string } }
}

export async function prepareNativeRuntime() {
  const root = resolve('.dev/project-workspace-e2e')
  const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
    teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
  const deviceId = 'project-e2e-native'
  const { request, ok } = fixtureApi(token, teamId, { readText: true })
  const userResult = await ok('/auth/me'),
    user = userResult.user ?? userResult

  assert.equal(user.email, 'project-e2e@example.test')
  const runtimeId = `local_${user.id}_${deviceId}`
  const eventual = async <T>(fn: () => Promise<T>, done: (t: T) => boolean, timeout = 120000) => {
    const end = Date.now() + timeout
    let last: T

    do {
      last = await fn()
      if (done(last)) return last
      await Bun.sleep(500)
    } while (Date.now() < end)
    throw new Error('Fixture timed out: ' + JSON.stringify(last!).slice(0, 2000))
  }
  const control = async (cwd: string, action: string, marker?: string) => {
    assert.ok(cwd.startsWith(root + '/'))
    const file = resolve(root, 'native-fixture-control', 'command-' + randomUUID() + '.json')

    await writeFile(file + '.tmp', JSON.stringify({ cwd, action, marker }))
    await rename(file + '.tmp', file)
    const result = await eventual<CommandResult | null>(
      () =>
        readFile(file + '.done', 'utf8')
          .then((v) => JSON.parse(v))
          .catch(() => null),
      (v) => Boolean(v),
      10000,
    )

    assert.ok(result)
    assert.equal(result.ok, true, result.error)

    return result
  }
  const route = (sid: string) => '/agent/conversations/' + sid
  const runs = (sid: string) => ok(route(sid) + '/project-workspace/runs')
  const fixturePath = resolve(root, 'native-run-ui-fixture.json')

  return {
    root,
    teamId,
    deviceId,
    request,
    ok,
    runtimeId,
    eventual,
    control,
    route,
    runs,
    fixturePath,
  }
}
