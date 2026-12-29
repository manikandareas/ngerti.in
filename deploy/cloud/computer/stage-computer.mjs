// Stages the immutable /opt/ngertiin tree for a private Computer snapshot from vetted
// archives. It never downloads, builds, installs or contacts a machine.
//
//   node deploy/cloud/computer/stage-computer.mjs --platform linux-x64 --runtime-version 0.27.3 \
//     --release <NGERTIIN_CLI_RELEASE_DIR>/0.27.3 --node <node-v22….tar.gz> --pi <pi.tar.gz> \
//     --sums <reviewed SHA256SUMS> --output <new directory>
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { findMissingShared } from '../../../apps/web/local-runtime/bundle-check.mjs'
import { bundleState } from '../../../apps/web/local-runtime/bundle-stamp.mjs'
import { ADAPTERS } from '../../../apps/web/local-runtime/prepare.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const PI_VERSION = '1.8.0'
const PI_PACKAGE = 'node_modules/@earendil-works/pi-coding-agent'
const PLATFORMS = {
  'linux-x64': { machine: 0x3e, arch: 'x86_64' },
  'linux-arm64': { machine: 0xb7, arch: 'aarch64' },
}
// What the host loads for Pi. Other agents' adapters and sign-in programs stay out.
const RUNTIME_FILES = [
  'attachment-job.mjs',
  'host.mjs',
  'ngertiin-LICENSE',
  'ngertiin-NOTICE',
  'openab',
  'openab-LICENSE',
  'panel-job.mjs',
  'pi-chat.mjs',
  'pi-login.mjs',
  'pi-session.mjs',
  'runtime-guard.sh',
  'session-home-reclaim-job.mjs',
]

function check(condition, message) {
  if (!condition) throw new Error(message)
}

const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

function checkElf(file, machine, name) {
  const head = readFileSync(file).subarray(0, 20)

  check(
    head.length === 20 &&
      head.readUInt32BE(0) === 0x7f454c46 &&
      head[4] === 2 &&
      head[5] === 1 &&
      head.readUInt16LE(18) === machine,
    `${name} is not a Linux binary for the requested platform`,
  )
}

function put(source, target, executable = false) {
  const info = statSync(source, { throwIfNoEntry: false })

  check(info?.isFile() && info.size, `Missing or empty input: ${basename(source)}`)
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(source, target)
  chmodSync(target, executable ? 0o755 : 0o644)
}

/** Copies plain files and directories. npm's .bin links are unused; any other link is refused. */
function putTree(source, target) {
  mkdirSync(target, { recursive: true })
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (entry.name === '.bin') continue
    const from = join(source, entry.name)
    const to = join(target, entry.name)

    if (entry.isDirectory()) putTree(from, to)
    else {
      check(entry.isFile(), `Not a plain file: ${from}`)
      copyFileSync(from, to)
      chmodSync(to, statSync(from).mode & 0o111 ? 0o755 : 0o644)
    }
  }
}

/** Every file in byte order, after giving each directory its installed mode. */
function seal(root, dir = root) {
  chmodSync(dir, 0o755)

  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    // sha256sum escapes these, which the installed check would misread.
    check(!/[\\\r\n]/u.test(entry.name), `Unsupported file name: ${path}`)

    return entry.isDirectory() ? seal(root, path) : [relative(root, path)]
  })
}

function readSums(file) {
  return new Map(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const match = /^([a-f0-9]{64}) [ *]([^/\\]+)$/u.exec(line)

        check(match, `Malformed checksum line: ${line}`)

        return [match[2], match[1]]
      }),
  )
}

function stageNode(unpacked, machine, platform, root) {
  const [name, ...rest] = readdirSync(unpacked)
  const match = /^node-v(\d+)\.(\d+)\.\d+-(linux-\w+)$/u.exec(name ?? '')
  const [major, minor] = [Number(match?.[1]), Number(match?.[2])]

  check(match && !rest.length && match[3] === platform, `Not a Node.js ${platform} release archive`)
  check(major > 22 || (major === 22 && minor >= 19), 'Pi needs Node.js 22.19 or newer')
  put(join(unpacked, name, 'bin/node'), join(root, 'bin/node'), true)
  put(join(unpacked, name, 'LICENSE'), join(root, 'node-LICENSE'))
  checkElf(join(root, 'bin/node'), machine, 'node')
}

function stagePi(unpacked, root) {
  const installed = join(unpacked, PI_PACKAGE, 'package.json')

  check(existsSync(installed), `The Pi archive must hold ${PI_PACKAGE}`)
  const { version, bin } = readJson(installed)

  check(version === PI_VERSION, `Expected Pi ${PI_VERSION}, found ${version}`)
  check(/^[\w./-]+$/u.test(bin?.pi ?? '') && !bin.pi.includes('..'), 'Pi names no safe entry')
  putTree(join(unpacked, 'node_modules'), join(root, 'pi/node_modules'))
  const entry = join('pi', PI_PACKAGE, bin.pi)

  check(existsSync(join(root, entry)), 'The Pi entry is missing')
  const wrapper = join(root, 'bin/pi')

  writeFileSync(wrapper, `#!/bin/sh\nexec /opt/ngertiin/bin/node /opt/ngertiin/${entry} "$@"\n`)
  chmodSync(wrapper, 0o755)
}

function stageRuntime(bundle, machine, root) {
  // The stamp covers the adapter sources and patches, and the openab source tree.
  check(bundleState(bundle) === 'ready', 'The agent bundle was not staged from this checkout')
  const manifest = readJson(join(bundle, 'manifest.json'))
  const { entry, version, patchTarget } = ADAPTERS.pi
  const pi = manifest.adapters.pi
  const adapter = join(bundle, 'adapters/pi')

  check(manifest.openab === 'openab' && manifest.openabCommit, 'The bundle names no openab build')
  check(pi?.entry === entry && pi.version === version, `Expected the ${version} adapter`)
  const installed = readJson(join(adapter, 'node_modules/pi-acp/package.json')).version

  check(`pi-acp@${installed}` === version, `Expected ${version}, found ${installed}`)
  check(
    readFileSync(join(adapter, patchTarget), 'utf8').includes('const updateNotice = null;'),
    'The Pi adapter is not patched',
  )
  const runtime = join(root, 'runtime')

  for (const file of RUNTIME_FILES) put(join(bundle, file), join(runtime, file), file === 'openab')
  checkElf(join(runtime, 'openab'), machine, 'openab')
  // Only the ACP server negotiates this subprotocol.
  check(readFileSync(join(runtime, 'openab')).includes('acp.v1'), 'openab lacks the ACP server')
  putTree(adapter, join(runtime, 'adapters/pi'))
  check(
    existsSync(join(runtime, 'adapters/pi/mcp-http-bridge.mjs')),
    'The Pi MCP bridge is missing',
  )
  const missing = findMissingShared(runtime, { pi: ADAPTERS.pi })

  check(!missing.length, `Missing shared runtime code: ${missing.join(', ')}`)
  writeFileSync(
    join(runtime, 'manifest.json'),
    `${JSON.stringify({ ...manifest, adapters: { pi } }, null, 2)}\n`,
  )
}

export function stage({ platform, version, release, node, pi, sums, output }) {
  const target = PLATFORMS[platform]

  check(target, `Unsupported platform: ${platform}`)
  const cargo = readFileSync(join(here, '../../../apps/cli/Cargo.toml'), 'utf8')
  const current = /^version = "([\d.]+)"$/mu.exec(cargo)?.[1]

  check(version === current, `This checkout builds ${current}, not ${version}`)
  check(basename(resolve(release)) === version, `The release directory is not for ${version}`)
  const out = resolve(output)

  check(!existsSync(out), `The output already exists: ${out}`)
  const cli = readdirSync(release).filter((name) =>
    new RegExp(`^ngertiin-${target.arch}-unknown-linux-(gnu|musl)\\.tar\\.gz$`, 'u').test(name),
  )

  check(cli.length === 1, `Expected one ${platform} CLI archive, found ${cli.length}`)
  const inputs = {
    cli: join(release, cli[0]),
    agent: join(release, `ngertiin-agent-${platform}.tar.gz`),
    node,
    pi,
  }
  const pinned = readSums(sums)
  // Beside the output, so the finished tree appears in one rename.
  const work = mkdtempSync(join(dirname(out), '.computer-stage-'))

  try {
    const unpacked = {}

    for (const [name, archive] of Object.entries(inputs)) {
      check(existsSync(archive), `Missing input: ${archive}`)
      check(digest(archive) === pinned.get(basename(archive)), `Checksum mismatch: ${archive}`)
      unpacked[name] = join(work, name)
      mkdirSync(unpacked[name])
      execFileSync('tar', ['-xzf', resolve(archive), '-C', unpacked[name]])
    }
    const root = join(work, 'ngertiin')

    mkdirSync(root)
    stageNode(unpacked.node, target.machine, platform, root)
    stagePi(unpacked.pi, root)
    stageRuntime(unpacked.agent, target.machine, root)
    put(join(unpacked.cli, 'ngertiin'), join(root, 'bin/ngertiin'), true)
    checkElf(join(root, 'bin/ngertiin'), target.machine, 'ngertiin')
    for (const script of ['activate-computer', 'verify-computer'])
      put(join(here, script), join(root, 'bin', script), true)
    put(join(here, 'ngertiin-private.service'), join(root, 'ngertiin-private.service'))
    writeFileSync(join(root, 'runtime-version'), `${version}\n`)
    chmodSync(join(root, 'runtime-version'), 0o644)
    chmodSync(join(root, 'runtime/manifest.json'), 0o644)
    const list = join(root, 'SHA256SUMS')
    const files = seal(root).sort()

    writeFileSync(list, files.map((file) => `${digest(join(root, file))}  ${file}\n`).join(''))
    chmodSync(list, 0o644)
    renameSync(root, out)

    return digest(join(out, 'SHA256SUMS'))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = ['platform', 'runtime-version', 'release', 'node', 'pi', 'sums', 'output']

  try {
    const { values } = parseArgs({
      options: Object.fromEntries(names.map((name) => [name, { type: 'string' }])),
    })

    for (const name of names) check(values[name], `Missing --${name}`)
    const id = stage({ ...values, version: values['runtime-version'] })

    console.log(`Staged ${resolve(values.output)}\nSHA256SUMS digest: ${id}`)
  } catch (error) {
    console.error(`stage-computer: ${error.message}`)
    process.exitCode = 1
  }
}
