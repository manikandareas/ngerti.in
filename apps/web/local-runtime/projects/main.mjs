// Data only. A desktop advertises this protocol only after launching the
// packaged worker, Git and the supported shell successfully.
import fs from 'node:fs'
import path from 'node:path'
import {
  absolute,
  assets,
  bash,
  check,
  decode,
  destination,
  directory,
  env,
  fixed,
  git,
  gitExe,
  home,
  line,
  repository,
  resource,
  run,
  windows,
  wire,
} from './core.mjs'
import { gitState, guardBoth, mutate, patch, readGit } from './git.mjs'
import { preview, restore, rewind, snapshot } from './checkpoints.mjs'
import { background, observe, receipt } from './receipts.mjs'

function work(request) {
  const { op, path: name } = request
  if (Object.hasOwn(assets, op)) return fixed(request)
  switch (op) {
    case 'probe':
      for (const asset of Object.values(assets)) check(fs.lstatSync(resource(asset)).isFile())
      run(gitExe, ['--version'], { timeout: 4000 })
      run(bash, windows ? ['--noprofile', '--norc', '-c', 'exit 0'] : ['-c', 'exit 0'], {
        timeout: 4000,
      })
      return 'windows-v1'
    case 'home':
      return home() + '\n'
    case 'browse': {
      const root = directory(name ?? home(), false, false)
      const folders = fs
        .readdirSync(root, { withFileTypes: true })
        .filter(
          (entry) => entry.isDirectory() && !entry.isSymbolicLink() && !entry.name.startsWith('.'),
        )
        .slice(0, 200)
      return root + '\n\0' + folders.map((entry) => entry.name + '\0').join('')
    }
    case 'inspect': {
      const root = directory(name, false, false)
      const top = line(root, ['rev-parse', '--show-toplevel'], { optional: true })
      return root + '\n\0' + (top ? directory(wire(top)) + '\n' : '') + '\0'
    }
    case 'common': {
      const root = repository(name)
      return (
        directory(wire(path.resolve(root, line(root, ['rev-parse', '--git-common-dir'])))) + '\n'
      )
    }
    case 'base': {
      const root = repository(name)
      git(root, ['check-ref-format', '--branch', request.branch])
      const base = line(root, [
        'rev-parse',
        '--verify',
        '--end-of-options',
        request.ref + '^{commit}',
      ])
      return base + '\n' + (request.includeHome ? home() + '\n' : '')
    }
    case 'worktree': {
      const root = repository(name)
      const target = absolute(request.destination)
      check(
        target.startsWith(home() + '/.ngertiin/project-worktrees/') &&
          /^[a-f0-9]{40,64}$/.test(request.baseCommit),
        18,
      )
      git(root, ['check-ref-format', '--branch', request.branch])
      return git(root, [
        'worktree',
        'add',
        '-b',
        request.branch,
        '--',
        destination(target, true),
        request.baseCommit,
      ])
    }
    case 'scratch': {
      check(absolute(name).startsWith(home() + '/.ngertiin/task-scratch/'), 18)
      fs.mkdirSync(destination(name, true))
      return ''
    }
    case 'provision': {
      const root = destination(name)
      if (request.source !== undefined) {
        const source = request.source
        if (!/^(?:https|ssh):\/\//.test(source)) directory(source, false, false)
        else {
          const url = new URL(source)
          check(!url.password && (url.protocol !== 'https:' || !url.username), 18)
        }
        return git(path.dirname(root), ['clone', '--progress', '--no-local', '--', source, root], {
          stdio: ['ignore', 'pipe', 'inherit'],
        })
      }
      fs.mkdirSync(root)
      return request.initGit ? git(directory(root), ['init', '-q']) : ''
    }
    case 'action':
      check(typeof request.command === 'string' && request.command.length <= 8192)
      return run(bash, [...(windows ? ['--noprofile', '--norc'] : []), '-c', request.command], {
        cwd: directory(name),
      })
    case 'state': {
      const { revision, status } = gitState(name)
      return Buffer.concat([Buffer.from(revision + '\n'), status])
    }
    case 'git':
      return readGit(name, request.args)
    case 'mutate':
      return mutate(name, request.input)
    case 'patch':
      return patch(name, request.args, request.noIndex)
    case 'snapshot':
      return snapshot(name, request.reference)
    case 'restore':
      return restore(name, request)
    case 'rewind':
      return rewind(name, request)
    case 'preview':
      return preview(name, request)
    case 'guard':
      guardBoth(name, request.checks)
      return ''
    default:
      check(false, 64)
  }
}

async function main() {
  env()
  const mode = process.argv[2]
  if (mode === '--probe') {
    const result = windows
      ? run(resource('openab.exe'), ['--desktop-project'], {
          input: Buffer.from('{"op":"probe"}').toString('base64url'),
          timeout: 6500,
        }).toString()
      : work({ op: 'probe' })
    check(result === 'windows-v1')
    return
  }
  const raw = fs.readFileSync(0, 'utf8')
  if (mode === '--background') {
    await background(JSON.parse(raw))
    return
  }
  const request = decode('ngertiin-project-v1:' + raw)
  if (mode === '--observe' && request.op === 'background') {
    process.stdout.write(JSON.stringify(observe(request)))
    return
  }
  check(
    mode === '--work' ||
      (mode === '--observe' && request.op === 'file' && request.input?.action === 'open'),
  )
  const result = request.op === 'receipt' ? receipt(request, work) : work(request)
  if (result != null) process.stdout.write(result)
}

main().catch((error) => {
  process.exitCode =
    Number.isInteger(error.status) && error.status > 0 && error.status <= 255 ? error.status : 1
})
