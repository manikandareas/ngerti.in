import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, rename } from 'node:fs/promises'

export async function finish({ format, seconds, wav, dest, title }) {
  const ff = (args) =>
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args], { stdio: 'inherit' })
  // Process the entire programme in two passes and keep the encoded picture unchanged.
  const norm = 'loudnorm=I=-14:TP=-1.8:LRA=9'
  const meter = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', wav, '-af', norm + ':print_format=json', '-f', 'null', '-'],
    { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' },
  )

  if (meter.status !== 0) throw Error(meter.stderr.slice(-400))
  const stats = JSON.parse(
    meter.stderr.slice(meter.stderr.lastIndexOf('{'), meter.stderr.lastIndexOf('}') + 1),
  )
  const filter =
    norm +
    ':measured_I=' +
    stats.input_i +
    ':measured_TP=' +
    stats.input_tp +
    ':measured_LRA=' +
    stats.input_lra +
    ':measured_thresh=' +
    stats.input_thresh +
    ':offset=' +
    stats.target_offset +
    ':linear=true:print_format=summary'
  console.log('Input mix', stats.input_i, 'LUFS,', stats.input_tp, 'dBTP')
  const partial = 'build/' + format + '-mux.mp4'
  await mkdir('output', { recursive: true })
  ff([
    '-i',
    'build/' + format + '.mp4',
    '-i',
    wav,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'copy',
    '-af',
    filter,
    '-ar',
    '48000',
    '-c:a',
    'aac',
    '-b:a',
    '256k',
    '-t',
    String(seconds),
    '-movflags',
    '+faststart',
    '-metadata',
    'title=' + title,
    partial,
  ])
  await rename(partial, dest)
  console.log(dest)
}
