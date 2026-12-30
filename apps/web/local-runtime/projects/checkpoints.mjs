import fs from 'node:fs'
import path from 'node:path'
import { check, directory, git, line, relative, repository, stat, wire, withTemp } from './core.mjs'
import { guard, guardBoth } from './git.mjs'

const oid = (value) => check(typeof value === 'string' && /^[a-f0-9]{40,64}$/.test(value))
const ref = (value) => {
  check(/^refs\/ngertiin\/checkpoints\/[a-f0-9]{64}\/(start|end|restore)$/.test(value))
  return value
}
const indexAt = (file) => ({ env: { ...process.env, GIT_INDEX_FILE: file } })
const indexPath = (root) => {
  const file = path.resolve(root, line(root, ['rev-parse', '--git-path', 'index']))
  directory(wire(path.dirname(file)))
  const info = stat(file)
  check(!info || (info.isFile() && info.nlink === 1n), 26)
  return file
}

export function snapshot(root, reference) {
  repository(root)
  const read = () => git(root, ['show', '-s', '--format=%H%n%ct%n%B', ref(reference)])
  if (line(root, ['rev-parse', '--verify', ref(reference)], { optional: true })) return read()
  check(line(root, ['config', '--bool', 'core.sparseCheckout'], { optional: true }) !== 'true', 19)
  const head = line(root, ['rev-parse', '--verify', 'HEAD'], { optional: true }) ?? '-'
  return withTemp((temp) => {
    const original = indexPath(root)
    let index = '-'
    if (stat(original)) {
      const copy = path.join(temp, 'original')
      fs.copyFileSync(original, copy, fs.constants.COPYFILE_EXCL)
      index = line(root, ['write-tree'], { ...indexAt(copy), optional: true }) ?? '-'
    }
    const working = indexAt(path.join(temp, 'working'))
    git(root, ['read-tree', index !== '-' ? index : head === '-' ? '--empty' : head], working)
    git(root, ['add', '-A', '--', '.'], working)
    const tree = line(root, ['write-tree'], working)
    const create = (value, input, parents = []) =>
      line(
        root,
        [
          '-c',
          'commit.gpgsign=false',
          '-c',
          'user.name=Ngertiin',
          '-c',
          'user.email=checkpoint@ngertiin.invalid',
          'commit-tree',
          value,
          ...parents,
        ],
        { input },
      )
    const parents = head === '-' ? [] : ['-p', head]
    if (index !== '-') parents.push('-p', create(index, 'Index snapshot\n'))
    const saved = create(tree, head + '\n' + index + '\n', parents)
    git(root, ['update-ref', reference, saved, '0'.repeat(saved.length)], { optional: true })
    return read()
  })
}

function collisions(root, working, current, target) {
  const key = (value) => value.replace(/\/$/, '').normalize('NFC').toLowerCase()
  const fields = (args) =>
    new TextDecoder('utf8', { fatal: true })
      .decode(git(root, args, working))
      .split('\0')
      .filter(Boolean)
  const excluded = fields(['ls-files', '--others', '--directory', '-z']).map(key).sort()
  const paths = new Set(excluded)
  check(!fields(['ls-tree', '-r', '-z', current]).some((entry) => entry.startsWith('160000 ')), 26)
  const seen = new Set()
  for (const entry of fields(['ls-tree', '-r', '-z', target])) {
    const tab = entry.indexOf('\t')
    check(tab > 0 && !entry.startsWith('160000 '), 26)
    const name = key(relative(entry.slice(tab + 1)))
    check(!seen.has(name), 26)
    seen.add(name)
    const parts = name.split('/')
    for (let i = 1; i <= parts.length; i++) check(!paths.has(parts.slice(0, i).join('/')), 25)
    let lo = 0,
      hi = excluded.length
    const prefix = name + '/'
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (excluded[mid] < prefix) lo = mid + 1
      else hi = mid
    }
    check(!excluded[lo]?.startsWith(prefix), 25)
  }
}

// Keep the real index locked through recapture, excluded-path checks and
// the staging-tree swap. A stale checkout must remain untouched.
export function restore(root, { expected, target, backupRef, preflight, checks }) {
  repository(root)
  if (checks) guardBoth(root, checks)
  for (const id of [
    expected.head,
    expected.indexTree,
    expected.commit,
    target.indexTree,
    target.commit,
  ])
    oid(id)
  check(line(root, ['config', '--bool', 'core.sparseCheckout'], { optional: true }) !== 'true', 26)
  const index = indexPath(root)
  check(
    stat(index)?.isFile() &&
      !/^[a-zS] /m.test(line(root, ['ls-files', '-v'])) &&
      !git(root, ['ls-files', '--unmerged']).length,
    26,
  )
  return withTemp((temp) => {
    const lock = index + '.lock'
    let fd
    try {
      fd = fs.openSync(lock, 'wx', 0o600)
    } catch {
      check(false, 24)
    }
    const owned = fs.fstatSync(fd, { bigint: true })
    const ours = () => {
      const info = stat(lock)
      return info?.isFile() && info.dev === owned.dev && info.ino === owned.ino && info.nlink === 1n
    }
    try {
      const [backup, , head, tree] = snapshot(root, ref(backupRef))
        .toString('utf8')
        .trimEnd()
        .split('\n')
      check(head === expected.head && tree === expected.indexTree, 24)
      const current = line(root, ['rev-parse', backup + '^{tree}'])
      check(
        current === line(root, ['rev-parse', expected.commit + '^{tree}']) &&
          line(root, ['rev-parse', 'HEAD']) === head,
        24,
      )
      const working = indexAt(path.join(temp, 'working'))
      git(root, ['read-tree', tree], working)
      git(root, ['add', '-A', '--', '.'], working)
      check(line(root, ['write-tree'], working) === current, 24)
      collisions(root, working, current, target.commit)
      const staging = path.join(temp, 'target')
      git(root, ['read-tree', target.indexTree], indexAt(staging))
      check(!/^160000 /m.test(line(root, ['ls-files', '-s'], indexAt(staging))), 26)
      // A repeated preview receipt cannot authorize a later staging-only edit.
      const realCopy = path.join(temp, 'verify')
      fs.copyFileSync(index, realCopy, fs.constants.COPYFILE_EXCL)
      check(line(root, ['write-tree'], indexAt(realCopy)) === tree && ours(), 24)
      if (preflight) return ''
      fs.writeFileSync(fd, fs.readFileSync(staging))
      fs.fsyncSync(fd)
      fs.closeSync(fd)
      fd = undefined
      git(root, ['read-tree', '-m', '-u', current, target.commit], { ...working, code: 27 })
      check(ours(), 27)
      try {
        fs.renameSync(lock, index)
      } catch {
        check(false, 27)
      }
      return backup + '\n'
    } finally {
      if (fd !== undefined) fs.closeSync(fd)
      if (ours()) fs.unlinkSync(lock)
    }
  })
}

export function rewind(root, { before, checkpoints, indexRef, targetRef }) {
  repository(root)
  return withTemp((temp) => {
    const working = indexAt(path.join(temp, 'index'))
    function reverse(key, reference) {
      let current = before[key]
      oid(current)
      for (const { baseline, end } of checkpoints) {
        oid(end[key])
        oid(baseline[key])
        git(root, ['read-tree', '--reset', current], working)
        git(
          root,
          ['read-tree', '-i', '-m', '--aggressive', end[key], current, baseline[key]],
          working,
        )
        current = line(root, ['write-tree'], working)
      }
      git(root, ['update-ref', ref(reference), current])
      return current
    }
    const index = reverse('indexTree', indexRef)
    const work = reverse('commit', targetRef)
    return Buffer.concat([
      Buffer.from(index + '\n' + work + '\n'),
      git(root, [
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--name-status',
        '-z',
        '-M',
        before.commit,
        work,
        '--',
      ]),
    ])
  })
}

export function preview(root, { rootRevision, before, side, base, targetRef }) {
  guard(root, rootRevision)
  for (const value of [before.commit, side.commit, base]) oid(value)
  return withTemp((temp) => {
    const working = indexAt(path.join(temp, 'index'))
    git(root, ['read-tree', before.commit], working)
    git(root, ['read-tree', '-i', '-m', '--aggressive', base, before.commit, side.commit], working)
    const tree = line(root, ['write-tree'], working)
    const diff = git(
      root,
      [
        'diff',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--no-renames',
        before.commit,
        tree,
        '--',
      ],
      working,
    )
    check(diff.length <= 100000, 2)
    git(root, ['update-ref', ref(targetRef), tree])
    return Buffer.concat([Buffer.from(tree + '\n'), diff, Buffer.from('\nNGERTIIN_END\n')])
  })
}
