import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  validProjectRoot,
  windowsComponent,
} from '../../../server/src/lib/agent/projects/project-path.ts'

export const windows = process.platform === 'win32'
export const program = fileURLToPath(import.meta.url)
export const resource = (name) => path.join(path.dirname(program), name)
export const wire = (value) =>
  windows ? value.replaceAll('\\', '/').replace(/^[a-z]:/, (drive) => drive.toUpperCase()) : value
export const gitExe = windows ? process.env.NGERTIIN_PROJECT_GIT : 'git'
export const bash = windows ? process.env.NGERTIIN_PROJECT_BASH : '/bin/sh'
export const assets = {
  file: 'project-file.mjs',
  discover: 'project-discover.mjs',
  layout: 'project-layout.cjs',
  retention: 'project-retention.cjs',
  pullContext: 'project-pull-context.cjs',
}

export function check(condition, code = 1) {
  if (!condition) throw Object.assign(new Error('Project operation refused'), { status: code })
}

export function env() {
  for (const key of Object.keys(process.env))
    if (/^(?:GIT_|NODE_OPTIONS$|ENV$|BASH_ENV$|SHELLOPTS$)/i.test(key)) delete process.env[key]
  Object.assign(process.env, {
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'core.longpaths',
    GIT_CONFIG_VALUE_0: 'true',
    GIT_CONFIG_KEY_1: 'protocol.ext.allow',
    GIT_CONFIG_VALUE_1: 'never',
  })
  if (windows) {
    check(
      [gitExe, bash].every(
        (file) => typeof file === 'string' && path.isAbsolute(file) && fs.statSync(file).isFile(),
      ),
    )
    process.env.HOME = process.env.USERPROFILE
    process.env.PATH = [path.dirname(gitExe), process.env.PATH].join(path.delimiter)
  }
}

export const stat = (name) => fs.lstatSync(name, { throwIfNoEntry: false, bigint: true })

export function absolute(name) {
  check(
    typeof name === 'string' &&
      validProjectRoot(name) &&
      path.isAbsolute(name) &&
      (!windows || /^[A-Za-z]:[\\/]/.test(name)),
    18,
  )
  check(!name.split(/[\\/]/).some((element) => element === '..' || element === '.'), 18)
  return wire(name)
}

export function relative(name) {
  check(
    typeof name === 'string' &&
      name.length > 0 &&
      name.length <= 4096 &&
      name.split('/').every((part) => windowsComponent(part) && part.toLowerCase() !== '.git'),
    18,
  )
  return name
}

// Never pass through a substituted folder, junction, or link. For new paths,
// verify each existing parent before creating the next component.
export function directory(value, create = false, canonical = true) {
  const name = absolute(value)
  let current = path.parse(name).root
  for (const part of name.slice(current.length).split('/').filter(Boolean)) {
    current = path.join(current, part)
    let info = stat(current)
    if (!info && create) {
      fs.mkdirSync(current, { mode: 0o700 })
      info = stat(current)
    }
    check(info?.isDirectory() && !info.isSymbolicLink(), 18)
  }
  const resolved = wire(fs.realpathSync.native(current))
  check(
    resolved === name || (windows && !canonical && resolved.toLowerCase() === name.toLowerCase()),
    18,
  )
  return resolved
}

export const home = () => directory(wire(os.homedir()), false, false)

export function destination(value, createParents = false) {
  const name = absolute(value)
  check(wire(path.parse(name).root) !== name, 18)
  directory(wire(path.dirname(name)), createParents)
  check(!stat(name), 17)
  return name
}

export const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64')
export const decode = (input) => {
  check(
    typeof input === 'string' &&
      input.length <= 1024 * 1024 &&
      input.startsWith('ngertiin-project-v1:'),
  )
  const data = JSON.parse(
    Buffer.from(input.slice('ngertiin-project-v1:'.length), 'base64url').toString('utf8'),
  )
  check(typeof data.op === 'string')
  return data
}

export function run(exe, args, opts = {}) {
  check(Array.isArray(args) && args.every((x) => typeof x === 'string' && !x.includes('\0')))
  const { optional = false, allowDiff = false, code = 1, ...options } = opts
  const result = spawnSync(exe, args, {
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  })
  check(!result.error && Number.isInteger(result.status), code)
  if (result.status !== 0 && !(allowDiff && result.status === 1)) {
    if (optional) return null
    check(false, code === 1 ? result.status : code)
  }
  return result.stdout ?? Buffer.alloc(0)
}

export function git(root, args, options = {}) {
  return run(gitExe, ['--no-pager', '--literal-pathspecs', ...args], { cwd: root, ...options })
}
export function line(root, args, options) {
  return git(root, args, options)?.toString('utf8').trimEnd()
}
export function repository(value) {
  const root = directory(value)
  check(wire(line(root, ['rev-parse', '--show-toplevel'])) === root, 18)
  return root
}

export function withTemp(callback) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ngertiin-project-'))
  try {
    return callback(dir)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

export function fixed(request) {
  const { op } = request
  check(Object.hasOwn(assets, op))
  const key = assets[op]
  const root =
    op === 'layout' || op === 'retention' ? absolute(request.path) : directory(request.path)
  const input =
    op === 'file'
      ? encode({ ...request.input, root })
      : op === 'retention'
        ? encode(request.input)
        : op === 'layout'
          ? encode({ path: root, repositories: request.repositories })
          : root
  return run(process.execPath, [resource(key)], { input, stdio: ['pipe', 'pipe', 'inherit'] })
}
