// Explicit protocol fixture: no model, credentials, provider billable call, or arbitrary commands.
// Real Ngertiin ACP client/tunnel, Mongo lifecycle and Git files exercise the integration.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, writeFile, realpath, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import type {
  SocketEvent,
  SocketLike,
} from '../apps/web/host/main/local-runtime/tunnel-streams'

type Session = {
  id: string
  cwd: string
  epoch: string
  revision: number
  state: 'active' | 'idle'
  execution: { id: string; state: 'active' | 'finished' } | null
  owner?: FixtureSocket
  held?: { socket: FixtureSocket; id: number }
}
class FixtureSocket implements SocketLike {
  readyState = 0
  private listeners = new Map<string, Set<(event: SocketEvent) => void>>()
  constructor(private readonly receive: (socket: FixtureSocket, data: string) => Promise<void>) {
    queueMicrotask(() => {
      if (this.readyState === 0) {
        this.readyState = 1
        this.emit('open', {})
      }
    })
  }
  addEventListener(type: string, listener: (event: SocketEvent) => void) {
    const set = this.listeners.get(type) ?? new Set()

    set.add(listener)
    this.listeners.set(type, set)
  }
  send(data: string) {
    void this.receive(this, data).catch(() => this.close(1011))
  }
  close(code = 1000) {
    if (this.readyState === 3) return
    this.readyState = 3
    this.emit('close', { code })
    this.listeners.clear()
  }
  deliver(frame: unknown) {
    if (this.readyState === 1) this.emit('message', { data: JSON.stringify(frame) })
  }
  private emit(type: string, event: SocketEvent) {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
export async function createFixtureRuntime(rootPath = resolve('.dev/project-workspace-e2e')) {
  const root = await realpath(rootPath)
  const folder = resolve(root, 'native-fixture-control')

  await mkdir(folder, { recursive: true, mode: 0o700 })
  const sessions = new Map<string, Session>()
  const snapshot = (s?: Session) => ({
    schemaVersion: 2,
    state: s?.state ?? 'idle',
    phase: s?.state === 'active' ? 'working' : 'idle',
    label: s?.state === 'active' ? 'Working…' : 'Ready',
    providerState: s?.state ?? 'idle',
    providerEpoch: s?.epoch ?? 'fixture-placeholder',
    operation: 'none',
    requestPending: false,
    tools: [],
    requests: [],
    automation: { pending: [], running: false, error: null },
    actions: {
      send: s?.state !== 'active',
      cancel: s?.state === 'active',
      steer: false,
      reply: false,
    },
    epoch: s?.epoch ?? 'fixture-placeholder',
    revision: s?.revision ?? 0,
    execution: s?.execution ?? null,
  })
  const reply = (socket: FixtureSocket, id: number, result: unknown) =>
    socket.deliver({ jsonrpc: '2.0', id, result })
  const fail = (socket: FixtureSocket, id: number, message: string) =>
    socket.deliver({ jsonrpc: '2.0', id, error: { code: -32602, message } })
  const update = (s: Session, body: unknown) =>
    s.owner?.deliver({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: s.id, update: body },
    })
  const status = (s: Session) =>
    update(s, { sessionUpdate: 'runtime_state', snapshot: snapshot(s) })
  const text = (s: Session, value: string) =>
    update(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: value } })
  const start = (s: Session) => {
    if (s.state === 'active') throw new Error('fixture already active')
    s.state = 'active'
    s.execution = { id: randomUUID(), state: 'active' }
    s.revision++
    status(s)
  }
  const finish = (s: Session) => {
    if (s.state !== 'active' || !s.execution) throw new Error('fixture not active')
    s.state = 'idle'
    s.execution = { ...s.execution, state: 'finished' }
    s.revision++
    status(s)
    if (s.held) {
      const held = s.held

      s.held = undefined
      reply(held.socket, held.id, { stopReason: 'end_turn' })
    }
  }
  const receive = async (socket: FixtureSocket, data: string) => {
    const r = JSON.parse(data),
      p = r.params ?? {},
      id = r.id

    if (r.method === 'initialize')
      return reply(socket, id, {
        protocolVersion: 1,
        agentCapabilities: {
          _meta: { 'dev.openab/permissionRelay': true, 'dev.openab/sessionAuthority': 2 },
        },
      })
    if (r.method === '_openab/runtime/state') return reply(socket, id, { state: 'ready' })
    if (r.method === 'session/new') {
      const cwd = await realpath(p._meta?.['dev.openab/workingDir'] ?? '').catch(() => null)

      if (!cwd || !cwd.startsWith(root + '/'))
        return fail(socket, id, 'Fixture checkout is not in fixture root')
      const s: Session = {
        id: 'sess_' + randomUUID(),
        cwd,
        epoch: randomUUID(),
        state: 'idle',
        revision: 0,
        execution: null,
        owner: socket,
      }

      sessions.set(s.id, s)

      return reply(socket, id, { sessionId: s.id, configOptions: [] })
    }
    const s = sessions.get(p.sessionId)

    if (r.method === '_openab/session/state') return reply(socket, id, snapshot(s))
    if (!s) return typeof id === 'number' ? fail(socket, id, 'Unknown fixture session') : undefined
    if (r.method === 'session/resume') {
      s.owner = socket
      reply(socket, id, { _meta: { 'dev.openab/sessionAlive': true } })
      if (s.state === 'active') {
        status(s)
        text(s, 'Fixture reattached.')
      }

      return
    }
    if (r.method === 'session/prompt') {
      if (s.state === 'active') return fail(socket, id, 'Fixture already active')
      s.owner = socket
      socket.deliver({
        jsonrpc: '2.0',
        method: '_openab/session/prompt_accepted',
        params: { sessionId: s.id, requestId: id },
      })
      start(s)
      const content = Array.isArray(p.prompt)
        ? p.prompt.map((part: any) => part.text ?? '').join('\n')
        : ''

      if (content.includes('hold fixture prompt')) {
        await writeFile(resolve(s.cwd, 'interactive-recovery.txt'), 'fixture interactive partial\n')
        text(s, 'Fixture interactive prompt remains active.')
        s.held = { socket, id }

        return
      }
      if (content.includes('multi file commit fixture')) {
        const git = (...args: string[]) => {
          const result = Bun.spawnSync(['git', '-C', s.cwd, ...args])

          if (result.exitCode) throw new Error('Fixture Git operation failed')
        }

        await mkdir(resolve(s.cwd, 'src'), { recursive: true })
        await writeFile(resolve(s.cwd, 'src/committed.ts'), 'export const committed = true\n')
        git('add', '--', 'src/committed.ts')
        git('commit', '-qm', 'fixture commit during turn')
        await writeFile(resolve(s.cwd, 'src/staged.ts'), 'export const staged = 1\n')
        git('add', '--', 'src/staged.ts')
        await writeFile(resolve(s.cwd, 'src/staged.ts'), 'export const staged = 2\n')
        await writeFile(resolve(s.cwd, 'src/untracked.bin'), Buffer.from([0, 255, 3, 4]))
        await unlink(resolve(s.cwd, 'base.txt'))
      } else await writeFile(resolve(s.cwd, 'interactive.txt'), 'fixture interactive edit\n')
      text(s, 'Fixture interactive result.')
      finish(s)

      return reply(socket, id, { stopReason: 'end_turn' })
    }
    if (r.method === 'session/cancel') {
      if (s.state === 'active') finish(s)

      return
    }
    if (r.method === 'session/close') {
      sessions.delete(s.id)

      return reply(socket, id, {})
    }
    if (r.method === '_openab/session/config_options')
      return reply(socket, id, { configOptions: [] })
    if (r.method === '_openab/session/requests') return reply(socket, id, { requests: [] })
    if (typeof id === 'number') return reply(socket, id, {})
  }
  let processing = false
  const timer = setInterval(async () => {
    if (processing) return
    processing = true
    try {
      for (const name of await readdir(folder)) {
        if (!/^command-[a-f0-9-]{36}\.json$/.test(name)) continue
        const pending = resolve(folder, name),
          working = pending + '.working',
          result = pending + '.done'

        await rename(pending, working).catch(() => {})
        let response: unknown

        try {
          const command = JSON.parse(await readFile(working, 'utf8'))
          const s = [...sessions.values()].find((s) => s.cwd === command.cwd)

          if (!s) throw new Error('Fixture session not found')
          if (command.action === 'start') {
            start(s)
            text(s, 'Fixture autonomous turn started.')
          } else if (command.action === 'edit') {
            if (s.state !== 'active') throw new Error('Fixture not active')
            await writeFile(
              resolve(s.cwd, 'runtime.txt'),
              String(command.marker ?? 'runtime fixture edit').slice(0, 100) + '\n',
            )
            text(s, 'Fixture wrote a file.')
          } else if (command.action === 'finish') {
            finish(s)
          } else if (command.action === 'state') {
            /* read only */
          } else throw new Error('Unknown fixture command')
          response = { ok: true, state: snapshot(s), nativeSessionId: s.id }
        } catch (error) {
          response = {
            ok: false,
            error: error instanceof Error ? error.message : 'Fixture failure',
          }
        }
        await writeFile(result + '.tmp', JSON.stringify(response))
        await rename(result + '.tmp', result)
      }
    } finally {
      processing = false
    }
  }, 100)

  timer.unref()

  return { connect: () => new FixtureSocket(receive), stop: () => clearInterval(timer) }
}
