import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, writeFile, mkdtemp, chmod, rm, mkdir, copyFile } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'

const directory = fileURLToPath(new URL('.', import.meta.url))
const label = process.argv[2]
assert.match(label ?? '', /^[a-zA-Z0-9_-]+$/)
const app = process.env.TAURI_BENCHMARK_BINARY
assert.ok(app, 'Set TAURI_BENCHMARK_BINARY to the existing debug Tauri executable')
const parameters = JSON.parse(await readFile(resolve(directory, 'parameters.json'), 'utf8'))
const windowParameters = JSON.parse(
  await readFile(resolve(directory, 'window-parameters.json'), 'utf8'),
)
const soakDurationMs = Number(process.env.BENCHMARK_SOAK_DURATION_MS ?? 0)
const soakIntervalMs = Number(process.env.BENCHMARK_SOAK_INTERVAL_MS ?? 60_000)
assert.ok(
  Number.isSafeInteger(soakDurationMs) && soakDurationMs >= 0 && soakDurationMs <= 86_400_000,
)
assert.ok(Number.isSafeInteger(soakIntervalMs) && soakIntervalMs >= 1000)
const startedAt = new Date().toISOString()
const soakWaves = Number(process.env.BENCHMARK_SOAK_WAVES ?? 0)
assert.ok(Number.isInteger(soakWaves) && soakWaves >= 0 && soakWaves <= 1000)
const home = await mkdtemp(resolve(tmpdir(), 'ngertiin-benchmark-'))
await chmod(home, 0o700)
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
}
const dist = process.env.BENCHMARK_DIST
  ? resolve(process.env.BENCHMARK_DIST)
  : resolve(directory, '.dist')
const webkitPids = () =>
  execFileSync('ps', ['-ax', '-o', 'pid=,rss=,comm='], { encoding: 'utf8' })
    .split('\n')
    .filter((s) => s.includes('com.apple.WebKit.WebContent'))
    .map((s) => {
      const [pid, rss] = s.trim().split(/\s+/)
      return { pid: Number(pid), rssKiB: Number(rss) }
    })
const bundle = resolve(home, 'Ngertiin Benchmark.app')
const contents = resolve(bundle, 'Contents')
await mkdir(resolve(contents, 'MacOS'), { recursive: true })
await mkdir(resolve(contents, 'Resources'), { recursive: true })
await copyFile(
  resolve(directory, '../apps/desktop/dist/app.icns'),
  resolve(contents, 'Resources/app.icns'),
)
await copyFile(app, resolve(contents, 'MacOS/ngertiin-desktop'))
await chmod(resolve(contents, 'MacOS/ngertiin-desktop'), 0o755)
await writeFile(
  resolve(contents, 'Info.plist'),
  '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>ngertiin-desktop</string><key>CFBundleIdentifier</key><string>in.ngertiin.desktop.benchmark</string><key>CFBundleName</key><string>Ngertiin Benchmark</string><key>CFBundleDisplayName</key><string>Ngertiin Benchmark</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>0.1</string><key>CFBundleIconFile</key><string>app.icns</string><key>LSMinimumSystemVersion</key><string>14.0</string><key>NSHighResolutionCapable</key><true/></dict></plist>',
)
execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', bundle], { stdio: 'ignore' })
const initialPids = new Set(webkitPids().map((p) => p.pid))
const processSamples = []
let lastSampleAt = Date.now()
let finish
const done = new Promise((r) => {
  finish = r
})
let child
let appPid
process.on('SIGTERM', () => finish({ error: 'Native benchmark stopped' }))
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (path === '/benchmark-result' || path === '/benchmark-sample') {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 1000000) {
        res.writeHead(413).end()
        return
      }
    }
    res.writeHead(204).end()
    const parsed = JSON.parse(body)
    if (path === '/benchmark-result') finish(parsed)
    else {
      const hostRssKiB = Number(
        execFileSync('ps', ['-p', String(appPid ?? child.pid), '-o', 'rss='], {
          encoding: 'utf8',
        }).trim(),
      )
      lastSampleAt = Date.now()
      processSamples.push({
        at: new Date().toISOString(),
        hostRssKiB,
        newWebContentProcesses: webkitPids().filter((p) => !initialPids.has(p.pid)),
        ui: parsed,
      })
      const sample = processSamples.at(-1)
      if (
        soakDurationMs &&
        (sample.hostRssKiB > windowParameters.soakMaxNativeHostRssKiB ||
          (sample.newWebContentProcesses.length === 1 &&
            sample.newWebContentProcesses[0].rssKiB >
              windowParameters.soakMaxNativeWebContentRssKiB))
      ) {
        finish({ error: 'Native RSS safety guard exceeded' })
        return
      }
      if (soakDurationMs)
        await writeFile(
          resolve(directory, 'results', label + '-tauri-progress.json'),
          JSON.stringify(
            {
              status: 'running',
              startedAt,
              updatedAt: new Date().toISOString(),
              targetMs: soakDurationMs,
              intervalMs: soakIntervalMs,
              processSamples,
            },
            null,
            2,
          ) + '\n',
        )
    }
    return
  }
  if (path === '/benchmark-parameters.json') {
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify({
        ...parameters,
        ...windowParameters,
        soakWaves,
        soakDurationMs,
        soakIntervalMs,
      }),
    )
    return
  }
  if (path === '/benchmark-native.js') {
    res.setHeader('Content-Type', 'text/javascript')
    res.end(await readFile(resolve(directory, 'native-scenario.js')))
    return
  }
  const file = resolve(dist, '.' + (path === '/' ? '/index.html' : path))
  if (!file.startsWith(dist + '/')) {
    res.writeHead(403).end()
    return
  }
  try {
    res.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream')
    const data = await readFile(file)
    res.end(
      path === '/'
        ? data.toString().replace('</body>', '<script src="/benchmark-native.js"></script></body>')
        : data,
    )
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = 'http://127.0.0.1:' + server.address().port
const temp = createServer()
await new Promise((r) => temp.listen(0, '127.0.0.1', r))
const uiPort = temp.address().port
await new Promise((r) => temp.close(r))
try {
  await writeFile(
    resolve(home, 'profile.json'),
    JSON.stringify({
      version: 2,
      managerId: randomUUID(),
      serverOrigin: origin,
      serverCertificate: null,
      initialPath: null,
      projectRoot: resolve(directory, '..'),
      uiPort,
    }),
    { mode: 0o600 },
  )
  await writeFile(
    resolve(home, 'window.json'),
    JSON.stringify({
      width: parameters.viewport.width,
      height: parameters.viewport.height,
      x: null,
      y: null,
      maximized: false,
    }),
    { mode: 0o600 },
  )
  child = spawn(
    '/usr/bin/open',
    [
      '-n',
      ...(process.env.BENCHMARK_NATIVE_BACKGROUND === '1' ? ['-g'] : []),
      '-a',
      bundle,
      '--env',
      'NGERTIIN_DESKTOP_HOME=' + home,
      '--env',
      'NGERTIIN_DESKTOP_VITE_URL=' + origin,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )
  for (let i = 0; i < 80; i++) {
    try {
      appPid = Number(
        execFileSync('lsof', ['-t', '-iTCP:' + uiPort, '-sTCP:LISTEN'], {
          encoding: 'utf8',
        }).trim(),
      )
      if (appPid > 1) break
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  if (!(appPid > 1)) {
    console.error(
      'profile',
      home,
      await readFile(resolve(home, 'tauri.log'), 'utf8').catch(() => ''),
    )
    throw Error('Native app did not start its isolated gateway')
  }
  console.log('isolated Tauri pid', appPid, 'profile', home)
  const timeout = setTimeout(
    () => finish({ error: 'Native benchmark timed out' }),
    Math.max(180000, soakWaves * 60000, soakDurationMs + 300000),
  )

  const monitor = setInterval(() => {
    try {
      process.kill(appPid, 0)
    } catch {
      finish({ error: 'Native benchmark process exited' })
    }
    if (soakDurationMs && Date.now() - lastSampleAt > soakIntervalMs + 180_000)
      finish({ error: 'Native benchmark sampling stalled; window may be occluded or suspended' })
  }, 10_000)
  const data = await done
  clearTimeout(timeout)
  clearInterval(monitor)
  const result = {
    scope:
      'Actual debug Tauri WKWebView, standalone fixture renderer, isolated disposable profile; RSS candidates are observed new WebContent processes, not proven attribution.',
    parameters,
    soakWaves,
    soakDurationMs,
    soakIntervalMs,
    artifactSha256: createHash('sha256')
      .update(await readFile(resolve(dist, 'index.html')))
      .digest('hex'),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    processSamples,
    data,
  }
  await writeFile(
    resolve(directory, 'results', label + '-tauri.json'),
    JSON.stringify(result, null, 2) + '\n',
  )
  if (soakDurationMs)
    await writeFile(
      resolve(directory, 'results', label + '-tauri-progress.json'),
      JSON.stringify(
        {
          status: data.error || data.errors?.length ? 'failed' : 'completed',
          startedAt,
          updatedAt: new Date().toISOString(),
          targetMs: soakDurationMs,
          intervalMs: soakIntervalMs,
          processSamples,
          errors: data.errors,
          error: data.error,
        },
        null,
        2,
      ) + '\n',
    )
  assert.ok(!data.error, data.error)
  assert.equal(data.errors?.length ?? 0, 0, data.errors?.join('\n'))
  console.log(
    'native Tauri completed',
    JSON.stringify(
      {
        taskOpenMs: data.taskOpenMs,
        anchor: data.anchor,
        snapshots: data.snapshots,
        processSamples,
      },
      null,
      2,
    ),
  )
} finally {
  if (appPid > 1) {
    try {
      process.kill(appPid, 'SIGTERM')
    } catch {}
    await new Promise((r) => setTimeout(r, 1200))
  }
  server.close()
  await rm(home, { recursive: true, force: true })
}
