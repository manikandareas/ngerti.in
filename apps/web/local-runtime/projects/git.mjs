import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { check, directory, git, line, relative, repository, stat, wire } from './core.mjs'

const sha = () => createHash('sha256')
const utf8 = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes)

// Hash the exact porcelain snapshot, index and refs as well as changed file
// bytes. A second edit with the same status letters must invalidate a review.
export function gitState(root) {
  repository(root)
  const status = git(root, ['status', '--porcelain=v1', '-z', '--branch', '--untracked-files=all'])
  const digest = sha()
  function include(value) {
    const size = Buffer.alloc(8)
    size.writeBigUInt64BE(BigInt(value?.length ?? 0))
    digest.update(size).update(value ?? '')
  }
  include(status)
  include(git(root, ['rev-parse', '--verify', 'HEAD'], { optional: true }))
  include(git(root, ['symbolic-ref', '-q', 'HEAD'], { optional: true }))
  include(git(root, ['ls-files', '--stage', '-z']))
  include(
    git(root, [
      'for-each-ref',
      '--format=%(refname) %(objectname) %(symref)',
      'refs/heads',
      'refs/remotes',
    ]),
  )
  include(git(root, ['config', '--null', '--get-regexp', '^remote\\.'], { optional: true }))
  let budget = 64 * 1024 * 1024
  const entries = utf8(status).split('\0')
  for (let i = 1; i < entries.length; i++) {
    const row = entries[i]
    if (!row) continue
    if (/[RC]/.test(row.slice(0, 2))) i++
    const name = relative(row.slice(3))
    const file = path.join(root, name)
    const info = stat(file)
    if (!info) {
      include('missing')
      continue
    }
    directory(wire(path.dirname(file)))
    include([info.mode, info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(','))
    if (info.isSymbolicLink()) include(fs.readlinkSync(file))
    else if (info.isFile() && info.size <= budget) {
      check(info.nlink === 1n, 18)
      const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
      try {
        const opened = fs.fstatSync(fd, { bigint: true })
        check(
          opened.isFile() &&
            opened.dev === info.dev &&
            opened.ino === info.ino &&
            opened.size === info.size,
          19,
        )
        const hash = sha()
        const buffer = Buffer.alloc(65536)
        let total = 0
        while (total <= Number(info.size)) {
          const n = fs.readSync(fd, buffer, 0, buffer.length, null)
          if (!n) break
          total += n
          hash.update(buffer.subarray(0, n))
        }
        check(
          total === Number(info.size) &&
            fs.fstatSync(fd, { bigint: true }).mtimeNs === info.mtimeNs,
          19,
        )
        include(hash.digest())
        budget -= total
      } finally {
        fs.closeSync(fd)
      }
    }
  }
  return { revision: digest.digest('hex'), status }
}
export function guard(root, revision) {
  check(
    typeof revision === 'string' &&
      /^[a-f0-9]{64}$/.test(revision) &&
      gitState(root).revision === revision,
    19,
  )
}
export function guardBoth(root, checks) {
  guard(checks.source, checks.sourceRevision)
  guard(root, checks.rootRevision)
}

export function readGit(root, args) {
  check(
    [
      'log',
      'remote',
      'for-each-ref',
      'rev-parse',
      'merge-base',
      'worktree',
      'show',
      'diff',
      'diff-tree',
      'status',
    ].includes(args[0]),
  )
  if (args[0] === 'remote') check(args.length === 1)
  if (args[0] === 'worktree') check(args[1] === 'list')
  check(
    !args.some((arg) => /^--(?:output(?:=|$)|ext-diff|textconv|exec-path|config-env)/.test(arg)),
  )
  return git(repository(root), args)
}

export function patch(root, args, noIndex) {
  check(
    ['diff', 'show', 'diff-tree'].includes(args[0]) &&
      !args.some((arg) => /^--(?:output(?:=|$)|ext-diff|textconv)/.test(arg)),
  )
  const data = git(repository(root), args, { allowDiff: noIndex === true })
  const hash = line(root, ['hash-object', '--stdin'], { input: data })
  return Buffer.concat([Buffer.from(hash + '\n' + data.length + '\n'), data.subarray(0, 262144)])
}
const validName = (value) =>
  typeof value === 'string' && !!value && !/^-|[\x00-\x1f\x7f]/.test(value)
export function mutate(root, input) {
  guard(root, input.expectedRevision)
  const paths = input.paths?.map(relative)
  const clean = () =>
    check(!git(root, ['status', '--porcelain=v1', '--untracked-files=all']).length, 17)
  const branch = (name) => {
    check(validName(name))
    git(root, ['check-ref-format', '--branch', name])
    return name
  }
  switch (input.action) {
    case 'stage':
      return git(root, ['add', '--', ...paths])
    case 'unstage':
      return git(root, [
        ...(line(root, ['rev-parse', '--verify', 'HEAD'], { optional: true })
          ? ['restore', '--staged']
          : ['rm', '--cached']),
        '--',
        ...paths,
      ])
    case 'commit':
      if (input.newBranch) git(root, ['switch', '--no-guess', '-c', branch(input.newBranch)])
      if (paths || input.all) git(root, ['add', '-A', '--', ...(paths ?? ['.'])])
      return git(root, ['commit', '-m', input.message, ...(paths ? ['--', ...paths] : [])])
    case 'switch':
      clean()
      return git(root, [
        'switch',
        '--no-guess',
        '--no-overwrite-ignore',
        '--',
        branch(input.branch),
      ])
  }
  const remote = input.remote
  check(validName(remote) && /^[A-Za-z0-9][A-Za-z0-9_./-]{0,255}$/.test(remote), 18)
  git(root, ['remote', 'get-url', remote], { code: 18 })
  if (input.action === 'fetch') return git(root, ['fetch', '--no-tags', remote])
  if (input.action === 'refresh_default') {
    const head = 'refs/remotes/' + remote + '/HEAD'
    git(root, ['check-ref-format', head], { code: 18 })
    const refs = line(root, ['ls-remote', '--symref', remote, 'HEAD'], { code: 20 })
    const found = /^ref:\s+(refs\/heads\/(\S+))\s+HEAD$/m.exec(refs)
    check(found && found[2] !== 'HEAD', 20)
    git(root, ['check-ref-format', found[1]], { code: 20 })
    const target = 'refs/remotes/' + remote + '/' + found[2]
    git(
      root,
      [
        'fetch',
        '--quiet',
        '--no-write-fetch-head',
        '--no-tags',
        '--no-recurse-submodules',
        '--refmap=',
        remote,
        found[1] + ':' + target,
      ],
      { code: 20 },
    )
    return git(root, ['symbolic-ref', head, target], { code: 20 })
  }
  const ref = 'refs/heads/' + line(root, ['symbolic-ref', '--short', 'HEAD'], { code: 18 })
  if (input.action === 'push' || input.action === 'publish')
    return git(root, [
      '-c',
      'push.followTags=false',
      'push',
      '--porcelain',
      ...(input.action === 'publish' ? ['--set-upstream'] : []),
      remote,
      'HEAD:' + ref,
    ])
  check(input.action === 'pull')
  clean()
  git(root, ['fetch', '--no-tags', remote, ref])
  return git(root, ['merge', '--ff-only', '--no-overwrite-ignore', 'FETCH_HEAD'])
}
