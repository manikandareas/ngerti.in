import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { check, decode, directory, home, program, resource, stat, windows, wire } from './core.mjs'

function claim(id, create) {
  check(/^[a-f0-9]{64}$/.test(id), 76)
  const base = directory(wire(path.join(home(), '.ngertiin', 'project-receipts')), true)
  const root = wire(path.join(base, id))
  let owned = false
  if (create) {
    try {
      fs.mkdirSync(root, { mode: 0o700 })
      owned = true
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  if (!stat(root)) return undefined
  directory(root)
  const identity = stat(root)
  const file = (name) => {
    const current = stat(directory(root))
    check(identity.dev === current.dev && identity.ino === current.ino, 76)
    return path.join(root, name)
  }
  return {
    owned,
    root,
    read(name) {
      const src = file(name)
      const info = stat(src)
      if (!info) return
      check(info.isFile() && info.nlink === 1n && info.size <= 1024 * 1024, 76)
      const fd = fs.openSync(src, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
      try {
        const opened = fs.fstatSync(fd, { bigint: true })
        check(opened.dev === info.dev && opened.ino === info.ino && opened.size === info.size, 76)
        return fs.readFileSync(fd)
      } finally {
        fs.closeSync(fd)
      }
    },
    write(name, data) {
      const tmp = file(randomUUID() + '.tmp')
      fs.writeFileSync(tmp, data, { mode: 0o600, flag: 'wx', flush: true })
      fs.renameSync(tmp, file(name))
    },
  }
}

export function receipt({ id, canCreate, command, outputLimit }, work) {
  const store = claim(id, canCreate === true)
  check(store, 75)
  const limit = Math.max(0, Math.min(Number(outputLimit ?? 900000), 900000))
  if (store.owned) {
    const request = decode(command)
    check(!['receipt', 'background'].includes(request.op))
    let code = 0,
      output
    try {
      output = work(request)
    } catch (error) {
      code = Number.isInteger(error.status) ? error.status : 1
    }
    store.write('output', Buffer.from(output ?? '').subarray(0, limit))
    store.write('status', String(code))
  }
  const status = store.read('status')?.toString()
  check(status && /^\d+$/.test(status), 75)
  return Buffer.concat([
    Buffer.from('NGERTIIN_RECEIPT:' + status + '\n'),
    store.read('output')?.subarray(0, limit) ?? Buffer.alloc(0),
  ])
}

// A poll may observe or request cancellation. Only the first exclusive mkdir
// owns a launch. A crash after that point stays unknown until reconciled.
export function observe({ id, input, cancel }) {
  const store = claim(id, !!input)
  if (!store) return { state: 'unknown' }
  if (cancel) store.write('cancel', '1')
  if (store.owned) {
    const now = Date.now()
    store.write('launch', JSON.stringify({ state: 'starting', heartbeat: now, startedAt: now }))
    const child = spawn(process.execPath, [program, '--background'], {
      windowsHide: true,
      detached: true,
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    child.once('error', () => {})
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify({ id, input }))
    child.unref()
  }
  const result = store.read('result')
  if (result) return JSON.parse(result)
  const code = store.read('status')
  if (code) return { state: Number(code) ? 'failed' : 'succeeded', exitCode: Number(code) }
  const progress = store.read('progress') ?? store.read('launch')
  if (progress) {
    const state = JSON.parse(progress)
    const age = Date.now() - state.heartbeat
    if (age >= 0 && age < (state.state === 'starting' ? 15000 : 8000)) return state
  }
  return { state: 'unknown' }
}

export async function background({ id, input }) {
  const store = claim(id, false)
  check(store && !store.read('result') && store.read('launch') && !store.read('progress'))
  const job = decode(input.command)
  check(['action', 'provision', 'file', 'mutate'].includes(job.op))
  const startedAt = Date.now()
  let phase,
    percent,
    tail = '',
    output = '',
    cancelled = false
  const progress = () =>
    store.write(
      'progress',
      JSON.stringify({
        state: cancelled ? 'cancelling' : 'running',
        heartbeat: Date.now(),
        startedAt,
        phase,
        percent,
      }),
    )
  const finish = (state, exitCode) =>
    store.write(
      'result',
      JSON.stringify({ state, exitCode, ...(input.kind === 'file_import' ? { output } : {}) }),
    )
  if (store.read('cancel')) {
    finish('cancelled', 130)
    return
  }
  progress()
  const child = spawn(
    windows ? resource('openab.exe') : process.execPath,
    windows ? ['--desktop-project'] : [program, '--work'],
    {
      env: { ...process.env, NGERTIIN_PROJECT_RECEIPT: store.root },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: !windows,
    },
  )
  child.stdin.on('error', () => {})
  child.stdin.end(input.command.slice('ngertiin-project-v1:'.length))
  child.stdout.on('data', (chunk) => {
    if (input.kind === 'file_import') output = (output + chunk.toString()).slice(0, 1024)
  })
  child.stderr.on('data', (chunk) => {
    if (!['file_import', 'clone'].includes(input.kind)) return
    const lines = (tail + chunk.toString()).slice(-4096).split(/[\r\n]/)
    tail = lines.pop() ?? ''
    for (const line of lines) {
      const match =
        /^(?:remote:\s*)?(Counting objects|Compressing objects|Receiving objects|Resolving deltas|Updating files|Downloading attachment):\s*(\d{1,3})%/.exec(
          line,
        )
      if (match && Number(match[2]) <= 100) {
        phase = match[1]
        percent = Number(match[2])
      }
    }
  })
  const timer = setInterval(() => {
    if (!cancelled && (store.read('cancel') || Date.now() - startedAt > 15 * 60 * 1000)) {
      if (windows) cancelled = child.kill('SIGKILL')
      else if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL')
          cancelled = true
        } catch {}
      }
    }
    progress()
  }, 400)
  try {
    const code = await new Promise((resolve, reject) => {
      child.once('close', resolve)
      child.once('error', reject)
    })
    if (code === 0) finish('succeeded', 0)
    else if (cancelled) finish('cancelled', 130)
    else if (Number.isInteger(code) && code > 0 && code < 256) finish('failed', code)
  } finally {
    clearInterval(timer)
  }
}
