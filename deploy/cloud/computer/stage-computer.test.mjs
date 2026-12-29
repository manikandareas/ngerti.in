// Synthetic archives and stubbed system tools in a temporary directory. Nothing here runs a
// real Linux binary: node --test deploy/cloud/computer/stage-computer.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { RUNTIME_DIR, stagedStamp } from '../../../apps/web/local-runtime/bundle-stamp.mjs'
import { ADAPTERS } from '../../../apps/web/local-runtime/prepare.mjs'
import { stage } from './stage-computer.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const cargo = readFileSync(join(here, '../../../apps/cli/Cargo.toml'), 'utf8')
const version = /^version = "([\d.]+)"$/mu.exec(cargo)[1]
const stamp = stagedStamp()
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'ng-computer-')))
let count = 0

after(() => rmSync(temp, { recursive: true, force: true }))

function write(file, content, mode = 0o644) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
  chmodSync(file, mode)
}
function elf(machine = 0x3e, tail = '') {
  const head = Buffer.alloc(64)

  head.set([0x7f, 0x45, 0x4c, 0x46, 2, 1])
  head.writeUInt16LE(machine, 18)

  return Buffer.concat([head, Buffer.from(tail)])
}

/** A complete set of inputs; `change` edits the unpacked trees before they are archived. */
function inputs(change = () => {}) {
  const dir = join(temp, `case-${String(count++)}`)
  const tree = Object.fromEntries(['cli', 'agent', 'node', 'pi'].map((n) => [n, join(dir, n)]))
  const nodeName = 'node-v22.23.5-linux-x64'
  const pkg = join(tree.pi, 'node_modules/@earendil-works/pi-coding-agent')
  const adapter = join(tree.agent, 'adapters/pi')

  write(join(tree.cli, 'ngertiin'), elf(), 0o755)
  write(join(tree.node, nodeName, 'bin/node'), elf(), 0o755)
  write(join(tree.node, nodeName, 'LICENSE'), 'license')
  write(join(pkg, 'package.json'), '{"version":"1.8.0","bin":{"pi":"dist/cli.js"}}')
  write(join(pkg, 'dist/cli.js'), 'cli')
  mkdirSync(join(tree.pi, 'node_modules/.bin'))
  symlinkSync('../missing', join(tree.pi, 'node_modules/.bin/pi'))
  write(join(tree.agent, 'openab'), elf(0x3e, 'acp.v1'), 0o755)
  for (const file of ['host.mjs', 'attachment-job.mjs', 'session-home-reclaim-job.mjs'])
    write(join(tree.agent, file), 'export {}\n')
  for (const file of ['openab-LICENSE', 'ngertiin-LICENSE', 'ngertiin-NOTICE', 'claude-login.mjs'])
    write(join(tree.agent, file), 'text')
  for (const file of [
    'panel-job.mjs',
    'pi-chat.mjs',
    'pi-login.mjs',
    'pi-session.mjs',
    'runtime-guard.sh',
  ])
    cpSync(join(RUNTIME_DIR, file), join(tree.agent, file))
  for (const file of ['session-home.mjs', 'mcp-http-bridge.mjs']) {
    mkdirSync(adapter, { recursive: true })
    cpSync(join(RUNTIME_DIR, file), join(adapter, file))
  }
  write(join(adapter, 'index.mjs'), 'export {}\n')
  write(join(adapter, 'node_modules/pi-acp/package.json'), '{"version":"0.0.34"}')
  write(join(adapter, ADAPTERS.pi.patchTarget), 'const updateNotice = null;')
  write(join(tree.agent, 'adapters/grok/index.mjs'), 'export {}\n')
  const { entry, version: pinned } = ADAPTERS.pi

  write(
    join(tree.agent, 'manifest.json'),
    JSON.stringify({
      stamp,
      openab: 'openab',
      openabCommit: 'a'.repeat(40),
      adapters: { pi: { entry, version: pinned }, grok: { entry, version: 'grok@acp-shim' } },
    }),
  )
  change({ ...tree, pkg, adapter })
  const release = join(dir, version)

  mkdirSync(release)
  const archives = {
    cli: join(release, 'ngertiin-x86_64-unknown-linux-gnu.tar.gz'),
    agent: join(release, 'ngertiin-agent-linux-x64.tar.gz'),
    node: join(dir, `${nodeName}.tar.gz`),
    pi: join(dir, 'pi-1.8.0-linux-x64.tar.gz'),
  }
  const sums = join(dir, 'SHA256SUMS')

  for (const [name, file] of Object.entries(archives)) {
    execFileSync('tar', ['-czf', file, '-C', tree[name], ...readdirSync(tree[name])])
    const hash = createHash('sha256').update(readFileSync(file)).digest('hex')

    appendFileSync(sums, `${hash}  ${basename(file)}\n`)
  }
  const { node, pi } = archives

  return {
    archives,
    args: { platform: 'linux-x64', version, release, node, pi, sums, output: join(dir, 'out') },
  }
}

test('stages only the Pi host, identically from the same inputs', () => {
  const { args } = inputs()
  const id = stage(args)
  const { output } = args
  const manifest = JSON.parse(readFileSync(join(output, 'runtime/manifest.json'), 'utf8'))

  assert.deepEqual(Object.keys(manifest.adapters), ['pi'])
  assert.deepEqual(readdirSync(join(output, 'runtime/adapters')), ['pi'])
  assert.ok(existsSync(join(output, 'runtime/pi-chat.mjs')))
  assert.ok(!existsSync(join(output, 'runtime/claude-login.mjs')))
  assert.ok(!existsSync(join(output, 'pi/node_modules/.bin')))
  assert.equal(readFileSync(join(output, 'runtime-version'), 'utf8'), `${version}\n`)
  assert.equal(stage({ ...args, output: `${output}-again` }), id)
  assert.throws(() => stage(args), /already exists/)
})

test('refuses mismatched or incomplete inputs and leaves nothing behind', () => {
  const cases = [
    [({ pkg }) => write(join(pkg, 'package.json'), '{"version":"1.7.0"}'), /Expected Pi 1\.8\.0/],
    [({ agent }) => write(join(agent, 'openab'), elf(0xb7, 'acp.v1')), /openab is not a Linux/],
    [({ agent }) => write(join(agent, 'openab'), elf()), /lacks the ACP server/],
    [({ cli }) => write(join(cli, 'ngertiin'), 'Mach-O'), /ngertiin is not a Linux/],
    [({ agent }) => rmSync(join(agent, 'host.mjs')), /Missing or empty input: host\.mjs/],
    [({ agent }) => write(join(agent, 'manifest.json'), '{}'), /not staged from this checkout/],
    [({ adapter }) => rmSync(join(adapter, 'session-home.mjs')), /Missing shared runtime code/],
    [({ adapter }) => write(join(adapter, ADAPTERS.pi.patchTarget), 'raw'), /not patched/],
    [({ pkg }) => symlinkSync('/etc/hosts', join(pkg, 'link')), /Not a plain file/],
  ]

  for (const [change, message] of cases) {
    const { args } = inputs(change)

    assert.throws(() => stage(args), message)
    assert.ok(!existsSync(args.output))
    assert.ok(!readdirSync(dirname(args.output)).some((name) => name.startsWith('.computer-')))
  }
  const { args, archives } = inputs()

  assert.throws(() => stage({ ...args, version: '0.0.1' }), /This checkout builds/)
  assert.throws(() => stage({ ...args, platform: 'darwin-arm64' }), /Unsupported platform/)
  appendFileSync(archives.pi, 'x')
  assert.throws(() => stage(args), /Checksum mismatch/)
})

/** The staged tree with runnable stand-ins and its fixed paths moved under the test directory. */
function installed() {
  const { args } = inputs()

  stage(args)
  const root = args.output
  const base = dirname(root)
  const [stubs, data] = [join(base, 'stubs'), join(base, 'data')]
  const home = join(data, 'home')
  const unit = join(base, 'etc/ngertiin-private.service')

  for (const dir of [home, join(base, 'linger'), join(base, 'run')])
    mkdirSync(dir, { recursive: true })
  const user = execFileSync('id', ['-un'], { encoding: 'utf8' }).trim()
  const uid = String(process.getuid())

  write(join(base, 'linger', user), '')
  mkdirSync(join(base, 'run', uid))
  write(join(root, 'bin/node'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`, 0o755)
  write(join(root, 'bin/ngertiin'), `#!/bin/sh\necho 'ngertiin ${version}'\n`, 0o755)
  write(join(root, 'runtime/openab'), '#!/bin/sh\necho openab\n', 0o755)
  write(
    join(root, 'pi/node_modules/@earendil-works/pi-coding-agent/dist/cli.js'),
    'console.log("1.8.0")\n',
  )
  const wrapper = join(root, 'bin/pi')

  write(wrapper, readFileSync(wrapper, 'utf8').replaceAll('/opt/ngertiin', root), 0o755)
  const listed = readFileSync(join(root, 'SHA256SUMS'), 'utf8').trim().split('\n')
  const lines = listed.map((line) => {
    const file = line.slice(66)

    return `${createHash('sha256')
      .update(readFileSync(join(root, file)))
      .digest('hex')}  ${file}\n`
  })

  writeFileSync(join(root, 'SHA256SUMS'), lines.join(''))
  cpSync(join(here, 'ngertiin-private.service'), unit, { recursive: true })
  write(join(stubs, 'sudo'), '#!/bin/sh\n[ "$STUB_SUDO" = 1 ]\n', 0o755)
  write(join(stubs, 'mountpoint'), '#!/bin/sh\nexit 0\n', 0o755)
  write(join(stubs, 'getent'), `#!/bin/sh\necho "u:x:1:1::${home}:/bin/sh"\n`, 0o755)
  write(
    join(stubs, 'stat'),
    `#!/bin/sh\n[ "$2" = %u ] && echo ${uid} || echo "\${STUB_DEVICE:-1}$([ "$3" = '${data}' ] || echo "$STUB_OTHER")"\n`,
    0o755,
  )
  write(
    join(stubs, 'systemctl'),
    `#!/bin/sh\necho "$@" >> '${base}/systemctl.log'\ncase "$*" in *FragmentPath*) echo '${unit}';; *ActiveState*) echo inactive;; esac\ncase "$*" in *' start '*) cat "$XDG_RUNTIME_DIR/ngertiin-private.join" "$XDG_RUNTIME_DIR/ngertiin-private.env" > '${base}/seen';; esac\n`,
    0o755,
  )
  if (spawnSync('sha256sum', ['--version']).error)
    write(join(stubs, 'sha256sum'), '#!/bin/sh\nexec shasum -a 256 "$@"\n', 0o755)
  const run = (name, env = {}) => {
    const script = join(base, name)

    writeFileSync(
      script,
      readFileSync(join(here, name), 'utf8')
        .replaceAll('/etc/systemd/user', dirname(unit))
        .replaceAll('/var/lib/systemd/linger', join(base, 'linger'))
        .replaceAll('/run/docker.sock', join(base, 'docker.sock'))
        .replaceAll('/run/user', join(base, 'run'))
        .replaceAll(/(?<![\w.])\/data\b/gu, data)
        .replaceAll('! -user root', `! -user ${user}`)
        .replaceAll('/opt/ngertiin', root)
        .replace('/usr/local/bin:/usr/bin:/bin', `${stubs}:/usr/local/bin:/usr/bin:/bin:/sbin`),
    )

    return spawnSync('sh', [script], {
      encoding: 'utf8',
      env: { HOME: home, NGERTIIN_RUNTIME_VERSION: version, ...env },
    })
  }

  return { root, base, home, run }
}

test('the prepared VM check accepts a clean install and refuses drift', () => {
  const { root, home, run } = installed()
  const refuses = (message, env) => {
    const result = run('verify-computer', env)

    assert.equal(result.status, 1)
    assert.match(result.stderr, message)
  }
  const clean = run('verify-computer')

  assert.equal(clean.status, 0, clean.stderr)
  refuses(/administrative access/, { STUB_SUDO: '1' })
  refuses(/not the server pin/, { NGERTIIN_RUNTIME_VERSION: '0.0.1' })
  refuses(/HOME is not on the \/?.*data disk/, { STUB_OTHER: '9' })
  mkdirSync(join(home, '.pi'))
  refuses(/would enter the snapshot/)
  rmSync(join(home, '.pi'), { recursive: true })
  write(join(root, 'bin/extra'), 'x')
  refuses(/unlisted files/)
  rmSync(join(root, 'bin/extra'))
  appendFileSync(join(root, 'runtime/host.mjs'), '//')
  refuses(/differ from the staged tree/)
})

test('the existing activation accepts the staged layout', () => {
  const { base, home, run } = installed()
  const env = { NGERTIIN_JOIN_TOKEN: 'fixture_token', NGERTIIN_API_URL: 'https://api.invalid' }
  const result = run('activate-computer', env)

  assert.equal(result.status, 0, result.stderr)
  assert.equal(
    readFileSync(join(base, 'seen'), 'utf8'),
    'fixture_token\nNGERTIIN_API_URL=https://api.invalid\n',
  )
  assert.deepEqual(readdirSync(join(base, 'run', String(process.getuid()))), [])
  assert.ok(existsSync(join(home, '.local/share/ngertiin/agent/auto-update.json')))
  assert.notEqual(run('activate-computer', { ...env, NGERTIIN_RUNTIME_VERSION: '9' }).status, 0)
  write(join(base, 'docker.sock'), '')
  assert.notEqual(run('activate-computer', env).status, 0)
  rmSync(join(base, 'docker.sock'))
  assert.notEqual(run('activate-computer', { ...env, STUB_OTHER: '2' }).status, 0)
})
