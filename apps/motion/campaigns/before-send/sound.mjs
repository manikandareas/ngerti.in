import { execFileSync } from 'node:child_process'
import { cache } from '../../audio/cache.mjs'
import { kit } from '../../audio/palette.mjs'
import { finish } from '../../scripts/finish.mjs'
import { bookends } from '../../components/bao-audio.mjs'

// All cut points refer to the cached ElevenLabs MCP performances, in seconds.
// No API calls during rendering, including when revising the final mix.
const rate = 48000,
  seconds = 38
const out = new Float32Array(seconds * rate * 2)
const voice = new Float32Array(out.length),
  music = new Float32Array(out.length),
  effects = new Float32Array(out.length)
const db = (n) => 10 ** (n / 20)
const sounds = new Map()
function get(name, filter) {
  const key = name + filter
  if (!sounds.has(key)) {
    const old = kit.find((s) => s.name === name)
    const source = old ? cache(old).file : 'audio/cache/before-send/' + name + '.audio'
    const bytes = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        source,
        '-af',
        filter,
        '-ar',
        String(rate),
        '-ac',
        '2',
        '-f',
        'f32le',
        '-',
      ],
      { maxBuffer: 24e6 },
    )
    sounds.set(key, new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4))
  }
  return sounds.get(key)
}
function place(
  name,
  start,
  level,
  {
    src = 0,
    len = Infinity,
    speed = 1,
    pan = 0,
    to = pan,
    attack = 0.002,
    fade = 0.016,
    filter = 'anull',
    bus = effects,
  } = {},
) {
  const source = get(name, filter)
  const pos = Math.round(start * rate)
  const count = Math.floor(
    Math.min((source.length / 2 - src * rate - 2) / speed, len * rate, bus.length / 2 - pos),
  )
  const gain = db(level)
  for (let j = 0; j < count; j++) {
    const i = src * rate + j * speed,
      k = Math.floor(i),
      f = i - k,
      left = k * 2,
      right = k * 2 + 1
    const u = j / count
    const a = pan + (to - pan) * u
    const g = gain * Math.min(1, j / (rate * attack), (count - j) / (rate * fade))
    const offset = (pos + j) * 2
    bus[offset] += (source[left] + f * (source[left + 2] - source[left])) * g * Math.sqrt(1 - a)
    bus[offset + 1] +=
      (source[right] + f * (source[right + 2] - source[right])) * g * Math.sqrt(1 + a)
  }
}

// Separate lines preserve breaths and the surprise without stretching the pause between clauses.
const lines = [
  [1.42, 0, 4.31, 1.052],
  [5.74, 4.66, 7.55, 1],
  [9.54, 7.85, 11.51, 1],
  [13.55, 11.61, 13.52, 1],
  [18.69, 14.08, 15.39, 1],
  [21.62, 15.51, 17.08, 1],
  [24.54, 17.14, 19.24, 1],
  [27.18, 19.75, 20.32, 1],
  [27.99, 20.4, 21.75, 1],
  [29.52, 21.77, 23.31, 1],
  [31.49, 23.61, 25.28, 1],
  [33.57, 25.34, 26.55, 1],
]
for (const [start, src, end, speed] of lines) {
  const filter =
    'atrim=start=' +
    src +
    ':end=' +
    end +
    ',asetpts=PTS-STARTPTS,highpass=f=73,acompressor=threshold=0.116:ratio=2.5:attack=5:release=88:makeup=1.5' +
    (speed === 1 ? '' : ',atempo=' + speed)
  place('narration1', start, 2.1, { bus: voice, filter, attack: 0.008, fade: 0.036 })
}

// The first downbeat of the full band lands on Milo. The keyboard and stopwatch play the break.
for (const [start, src, len] of [
  [1.478, 4, 12],
  [15.978, 20, 11],
  [33.11, 29.5, 4.89],
]) {
  place('score', start, 0, {
    bus: music,
    src,
    len,
    attack: 0.01,
    fade: 0.09,
    filter: 'highpass=f=38,equalizer=f=2150:t=q:w=1:g=-2.5',
  })
}
const automation = [
  [0, -12],
  [1.6, -12],
  [5.35, -11],
  [5.5, -15],
  [5.8, -18],
  [8.5, -18],
  [8.95, -13.5],
  [9.45, -17.5],
  [12.62, -18.8],
  [13.37, -26],
  [15.97, -8.7],
  [17.9, -9.6],
  [18.65, -18],
  [19.83, -18],
  [20.18, -12.4],
  [21.45, -14],
  [21.66, -18],
  [22.98, -18],
  [23.4, -13.7],
  [24.43, -16],
  [24.63, -18],
  [26.37, -18],
  [26.66, -13],
  [26.98, -17],
  [32.48, -13.7],
  [32.75, -14.5],
  [33.17, -13.5],
  [33.49, -18],
  [34.55, -18],
  [35.2, -10],
  [36.2, -12],
  [38, -35],
]
let seg = 1
for (let i = 0; i < rate * seconds; i++) {
  const t = i / rate
  if (t > automation[seg][0]) seg++
  const [a, x] = automation[seg - 1],
    [b, y] = automation[seg]
  const level = db(x + ((y - x) * (t - a)) / (b - a))
  music[i * 2] *= level
  music[i * 2 + 1] *= level
}
bookends(place)

const swipe = (at, speed, gain, pan) =>
  place('swoop', at - 0.44 / speed, gain, { speed, pan, to: -pan })
const click = (at, speed = 1, gain = -1, pan = 0) =>
  place('tap', at - 0.017 / speed, gain, { len: 0.11, speed, pan })
const note = (at, speed = 1, gain = -19, pan = 0) =>
  place('pop', at - 0.04 / speed, gain, { speed, pan, len: 0.25 })
swipe(1.42, 1.55, -13, -0.53)
for (const [i, t] of [1.6, 2.1, 2.86, 3.11, 3.82, 4.04].entries())
  click(t, i % 2 ? 1.24 : 0.93, -2, i % 2 ? 0.42 : -0.44)
place('count', 4.34, -14, { len: 0.31, speed: 0.91, pan: 0.04 })
swipe(5.34, 0.94, -8, 0.67)
note(6.05, 1.17, -18, 0.38)
place('dawnRise', 7.43, -22, { speed: 1.55, pan: -0.3, to: 0.4 })
for (const at of [8.58, 8.81, 9.03]) click(at, 1.32, -3, 0.31)
place('paper', 9.16, -7.2, { speed: 1.03, pan: -0.85, to: 0.8 })
swipe(11.08, 1.41, -15, -0.3)
note(12.19, 0.74, -16, -0.28)
place('tick', 12.52, -10.5, { len: 0.91, speed: 0.69, pan: 0.27 })
place('type', 13.53, 1.5, { len: 0.99, speed: 1.26 })
click(14.55, 0.81, 1)
swipe(15.98, 0.73, -5, -0.63)
place('dawnRise', 16.01, -11, { speed: 0.86, pan: -0.49, to: 0.5 })
for (const [i, at] of [16.49, 17.02, 17.55].entries())
  note(at, [0.85, 1.07, 1.31][i], -17, -0.47 + 0.45 * i)
swipe(18.24, 1.11, -8, 0.57)
place('tick', 18.75, -5, { speed: 1.05, len: 1.4, pan: 0.28 })
place('count', 19.54, -14, { speed: 1.21, len: 0.66, pan: 0.19 })
note(20.24, 1.12, -14, 0.44)
swipe(21.48, 1.42, -14, 0.45)
place('pencil', 21.66, 9, { len: 0.62, speed: 1.26, pan: -0.46, to: 0.42 })
place('pencil', 22.55, 11.5, { src: 0.21, speed: 1.23, len: 1.06, pan: -0.54, to: 0.44 })
place('folds', 24.33, 1, { speed: 0.83, pan: -0.37, to: 0.45 })
for (const [i, at] of [25.66, 25.91, 26.17].entries()) click(at, 0.86 + 0.2 * i, 2, 0.21 + i * 0.1)
place('pencil', 27.52, 1.1, { src: 0.42, len: 0.62, speed: 1.54, pan: -0.17 })
place('ready', 28.47, -25, { speed: 0.84, len: 0.63, pan: -0.13 })
place('type', 30.88, -7, { src: 0.34, len: 0.3, speed: 1.46 })
click(31.29, 1.1, 3)
swipe(31.55, 1.68, -12, -0.4)
place('enter', 32.739, 1.6, { speed: 0.91 })
place('enter', 32.615, -4, { speed: 0.6, filter: 'lowpass=f=460' })
swipe(33.29, 0.99, -13, -0.66)
note(33.68, 1.26, -19, 0.38)
swipe(35.34, 1.48, -13, -0.39)

for (let i = 0; i < out.length; i++) out[i] = voice[i] + music[i] + effects[i]
const wav = 'build/send-mix.wav'
execFileSync(
  'ffmpeg',
  [
    '-nostdin',
    '-v',
    'error',
    '-y',
    '-f',
    'f32le',
    '-ar',
    String(rate),
    '-ac',
    '2',
    '-i',
    '-',
    '-af',
    'alimiter=limit=0.48:attack=4:release=67:level=false:latency=true',
    '-c:a',
    'pcm_f32le',
    wav,
  ],
  { input: out },
)
await finish({
  format: 'send',
  dest: 'output/Ngertiin-Before-I-Hit-Send.mp4',
  title: 'Ngertiin — Before I Hit Send',
  seconds,
  wav,
})
