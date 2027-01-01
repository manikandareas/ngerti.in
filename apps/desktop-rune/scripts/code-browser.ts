// A real Chromium with a disposable profile and one loopback-only page.
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findBrowser, launchChromium } from '../../web/host/main/local-runtime/cli-chromium'
import { ProjectBrowserPool, type Viewer } from '../../web/host/main/local-runtime/project-browser'

const browser = findBrowser()
if (!browser || process.platform === 'win32')
  throw Error('A local macOS or Linux Chromium is required')
const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const tab = crypto.randomUUID()
const html = `<!doctype html><meta charset="utf-8">
<style>
body{background:#ffe5ad}
input,button{position:absolute;left:32px;top:24px;width:360px;height:68px;font:24px system-ui}
button{top:124px}
</style>
<input id="entry" aria-label="Project title" placeholder="Type a title">
<button id="hide">Mark private</button>
<script>
entry.oninput = () => {
 if (entry.value === 'Snow · 雪') {
   document.body.style.background = '#a7f3d0'
   history.replaceState(null, '', '/typed')
 }
}
hide.onclick = () => document.body.setAttribute('data-private','')
</script>`
const executable = join(root, 'launch')
process.env.RUNE_FIXTURE_BROWSER = browser
await writeFile(
  executable,
  `#!/bin/sh
root=$(dirname "$0")
exec env -i PATH="$PATH" HOME="$root" TMPDIR="$root" XDG_CONFIG_HOME="$root" XDG_CACHE_HOME="$root" \\
  "$RUNE_FIXTURE_BROWSER" --use-mock-keychain --password-store=basic --disable-breakpad \\
  --proxy-server=http://127.0.0.1:1 '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1' "$@"
`,
  { mode: 0o700 },
)
let host: ReturnType<typeof launchChromium> | undefined
const pool = new ProjectBrowserPool(
  () => (host = launchChromium(executable, join(root, 'profile'))),
)
let view: Viewer | undefined
let ended = false
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(req, server) {
    const path = new URL(req.url).pathname
    if (path === '/')
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    if (path === '/view/' + tab && !view && server.upgrade(req)) return
    return new Response(null, { status: 404 })
  },
  websocket: {
    async open(ws) {
      try {
        view = await pool.attach(
          { type: 'open', team: 'team', session: 'project', scope: 'test', tab, profile: 'task' },
          (event) => {
            ws.send(JSON.stringify(event))
          },
          () => ws.close(),
        )
      } catch (error) {
        console.error(
          'Chromium fixture failed:',
          error instanceof Error ? error.message : 'Launch failed',
        )
        ws.close()
      }
    },
    message(ws, data) {
      const message = JSON.parse(String(data))
      if (message.type === 'end') {
        ended = true
        view?.close(false)
        return
      }
      if (message.type === 'navigate' && message.url !== 'http://127.0.0.1:' + server.port + '/') {
        ws.close()
        return
      }
      view?.send(message)
    },
    close() {
      view?.close(false)
    },
  },
})
try {
  const result = Bun.spawn(
    [
      'cargo',
      'test',
      '--locked',
      '--offline',
      '-j',
      '3',
      'isolated_chromium_recording',
      '--',
      '--ignored',
      '--nocapture',
    ],
    {
      cwd: join(import.meta.dir, '..'),
      env: {
        ...process.env,
        NGERTIIN_RUNE_BROWSER_FIXTURE: root,
        NGERTIIN_RUNE_BROWSER_TAB: tab,
        NGERTIIN_RUNE_BROWSER_PORT: String(server.port),
      },
      stdout: 'inherit',
      stderr: 'inherit',
    },
  )
  if ((await result.exited) || !ended) throw Error('Rune did not finish the browser check')
  const video = join(root, 'capture.avi')
  const probe = Bun.spawnSync([
    'ffprobe',
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=codec_name,width,height,nb_frames,r_frame_rate',
    '-of',
    'json',
    video,
  ])
  const stream = JSON.parse(probe.stdout.toString()).streams[0]
  if (
    probe.exitCode ||
    stream.codec_name !== 'mjpeg' ||
    stream.width !== 1024 ||
    stream.height !== 640 ||
    stream.r_frame_rate !== '4/1' ||
    +stream.nb_frames < 3
  )
    throw Error('Invalid preview movie')
  for (const path of [video, join(root, 'frame.jpg')]) {
    const decoded = Bun.spawnSync(
      ['ffmpeg', '-nostdin', '-v', 'error', '-xerror', '-i', path, '-f', 'null', '-'],
      { stderr: 'inherit' },
    )
    if (decoded.exitCode) throw Error('Failed to decode recording or screenshot')
  }
  console.log('Decoded the complete MJPEG recording and screenshot', stream)
} finally {
  view?.close(false)
  server.stop(true)
  if (host) {
    host.write.end()
    await host.exited
  }
  await rm(root, { recursive: true, force: true })
}
