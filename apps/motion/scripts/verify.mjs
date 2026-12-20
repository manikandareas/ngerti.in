import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { format, seconds, width, height } from './formats.mjs'

const name =
  format === 'send' ? 'output/Ngertiin-Before-I-Hit-Send' : 'output/Ngertiin-Morning-Routine'
const file = ['wide', 'send'].includes(format) ? name + '.mp4' : 'build/' + format + '-audio.mp4'
const dir = 'build/qa/' + format
await mkdir(dir, { recursive: true })
const { streams } = JSON.parse(
  execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]),
)
const v = streams.find((s) => s.codec_type === 'video')
const a = streams.find((s) => s.codec_type === 'audio')
assert.equal(streams.length, 2)
assert.deepEqual(
  [v.codec_name, v.width, v.height, v.avg_frame_rate, v.pix_fmt, +v.nb_frames],
  ['h264', width, height, '60/1', 'yuv420p', 60 * seconds],
)
assert.deepEqual([a.codec_name, a.channels, +a.sample_rate], ['aac', 2, 48000])
assert.ok(Math.abs(+a.duration - seconds) < 0.03 && Math.abs(+v.duration - seconds) < 0.001)
const meter = spawnSync(
  'ffmpeg',
  [
    '-nostats',
    '-hide_banner',
    '-xerror',
    '-i',
    file,
    '-af',
    'ebur128=peak=true',
    '-vf',
    'blackdetect=d=0.08',
    '-f',
    'null',
    '-',
  ],
  { encoding: 'utf8' },
)
assert.equal(meter.status, 0, meter.stderr.slice(-500))
assert.ok(!meter.stderr.includes('black_start:'))
const summary = meter.stderr.split('Summary:').at(-1)
const loudness = Number(summary.match(/I:\s+(-?[\d.]+) LUFS/)?.[1])
const peak = Number(summary.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1])
console.log({ file, width, height, seconds, frames: v.nb_frames, loudness, peak })
assert.ok(Math.abs(loudness + 14) <= 1 && peak <= -1)
const ff = (args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', file, ...args])
ff([
  '-vf',
  'fps=4,scale=360:-2,tile=4x5:padding=4:color=0xbcbcbc',
  '-q:v',
  '2',
  dir + '/sheet-%02d.jpg',
])
if (format === 'send') ff(['-ss', '17.18', '-frames:v', '1', name + '.png'])
if (format === 'wide') ff(['-ss', '0.95', '-frames:v', '1', name + '.png'])
