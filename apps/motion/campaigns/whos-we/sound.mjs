import { execFileSync as exec } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { bookends } from '../../components/bao-audio.mjs'
import { hz as rate, pcm } from './dialogue.mjs'
import { finish } from '../../scripts/finish.mjs'
const path = 'build/we-final/'
const cache = 'audio/cache/whos-we/'
const D = 40,
  tau = 2 * Math.PI,
  sin = Math.sin,
  pi = Math.PI
const mix = new Float32Array(rate * D * 2),
  fx = new Float32Array(mix.length)
const db = (n) => Math.pow(10, n / 20),
  freq = (n) => 440 * 2 ** ((n - 69) / 12)
let seed = 748
function noise() {
  seed = (seed * 16807) % 2147483647
  return seed / 1073741824 - 1
}
function play(start, duration, gain, pan, fn, bus = mix, pan2 = pan) {
  const off = Math.round(start * rate),
    n = Math.round(rate * duration),
    a = db(gain)
  for (let i = 0; i < n && off + i < D * rate; i++) {
    const t = i / rate,
      u = i / n,
      lr = pan + u * (pan2 - pan),
      v = fn(t, u, i) * a * (1 - u ** 12)
    bus[2 * (off + i)] += v * Math.sqrt(1 - lr)
    bus[2 * (off + i) + 1] += v * Math.sqrt(1 + lr)
  }
}

const stereo = new Float32Array(mix.length)
const stems = {}
function stem(
  name,
  start,
  src,
  duration,
  level,
  { attack = 0.006, fade = 0.012, filter = 'anull', speed = 1 } = {},
) {
  const samples = (stems[name] ??= pcm(cache + name + '.audio', filter, 2))
  const peak = db(level),
    off = Math.round(start * rate),
    source = Math.round(src * rate)
  for (let j = 0; j < Math.round(duration * rate); j++) {
    const t = j / rate,
      vol = peak * Math.min(1, t / attack, (duration - t) / fade)
    const i = (source + Math.round(j * speed)) * 2
    if (i >= samples.length) break
    stereo[2 * (off + j)] += vol * samples[i]
    stereo[2 * (off + j) + 1] += vol * samples[i + 1]
  }
}
// Split the 120 BPM master at beat boundaries. Bring the rhythm section in
// as the studio appears and pull out the downbeat before the final tap.
stem('score', 11.5, 0, 4, -1.8, { attack: 0.001 })
stem('score', 15.5, 7.5, 0.5, -2.5, { attack: 0.001 })
stem('score', 16, 10, 6, -4.5, { attack: 0.001 })
stem('score', 22, 8, 7.5, -4.25, { attack: 0.001, fade: 0.14 })
stem('score', 30.46, 16, 5.22, -4.5, { attack: 0.001, fade: 0.69 })
// Reintroduce the same foliage when the call resumes.
const leaves = { attack: 0.65, fade: 0.51, filter: 'highpass=f=180,lowpass=f=6400' }
stem('air', 1.39, 0.72, 4.4, 2, leaves)
stem('air', 5.53, 1.5, 5.98, 4, leaves)
stem('air', 15.65, 0.25, 3.35, 9, leaves)
stem('air', 26.49, 2, 3.8, 10, leaves)
stem('air', 35.02, 3.6, 2.56, 9, leaves)
stem('trail', 26.1, 0.06, 3.46, 10.5, { speed: 0.77, fade: 0.38 })
const memo = {}
function place(
  name,
  start,
  level,
  {
    src = 0,
    len = 999,
    attack = 0.001,
    fade = 0.016,
    speed = 1,
    pan = 0,
    to = pan,
    filter = 'anull',
  } = {},
) {
  const id = name + filter
  if (!memo[id]) {
    const sample =
      readdirSync('audio/cache').find((f) => f.startsWith(name + '-') && f.endsWith('.mp3')) ||
      'before-send/' + name + '.audio'
    memo[id] = pcm('audio/cache/' + sample, filter)
  }
  const data = memo[id],
    d = Math.min((data.length / rate - src) / speed, len)
  play(
    start,
    d,
    level,
    pan,
    (t, u) => data[Math.floor((t * speed + src) * rate)] * Math.min(1, t / attack, (d - t) / fade),
    fx,
    to,
  )
}
function note(t, n, d, g = -20, pan = 0, kind = 'mallet') {
  const w = tau * freq(n)
  play(t, d, g, pan, (x, u) => {
    const a = w * x
    if (kind === 'pluck')
      return (
        (sin(a) + 0.28 * sin(2 * a) + 0.21 * sin(3 * a) + 0.07 * sin(a * 5)) *
        0.75 *
        Math.min(1, x / 0.006) *
        Math.exp(-u * 3.45)
      )
    if (kind === 'chip')
      return (
        (0.76 * sin(a) + 0.24 * sin(3 * a) + 0.14 * sin(5 * a) + 0.087 * sin(7 * a)) *
        (1 - u ** 1.3) *
        Math.min(1, x / 0.008)
      )
    if (kind === 'bass')
      return (
        (sin(a) + 0.165 * sin(a * 2) + 0.12 * sin(3 * a)) *
        0.84 *
        Math.min(1, x / 0.012) *
        Math.exp(-1.55 * u)
      )
    if (kind === 'keys')
      return (
        (sin(a + 0.38 * sin(2 * a) * Math.exp(-5 * u)) +
          0.22 * sin(a * 1.004) +
          0.14 * sin(a * 3)) *
        0.73 *
        Math.min(1, x / 0.008) *
        Math.exp(-2 * u)
      )
    return (
      (sin(a) +
        0.36 * sin(a * 3.017) * Math.exp(-8 * u) +
        0.21 * sin(4.04 * a) * Math.exp(-9 * u)) *
      0.87 *
      Math.min(1, x / 0.002) *
      Math.exp(-4.5 * u)
    )
  })
}
function bend(t, f1, f2, d, g, pan = 0) {
  play(
    t,
    d,
    g,
    pan,
    (x, u) => sin(tau * x * (f1 + 0.5 * (f2 - f1) * u)) * Math.sin(pi * u) ** 0.52,
    fx,
  )
}
function dust(t, d, g, pan = 0) {
  let last = 0
  play(
    t,
    d,
    g,
    pan,
    (x, u) => {
      let n = noise(),
        v = n - last
      last = n
      return v * Math.exp(-u * 7)
    },
    mix,
  )
}
function tick(t, pan = 0, speed = 1, g = 1) {
  place('tap', t - 0.014 / speed, g, { pan, speed, len: 0.075 })
}
function swish(t, pan = 0, speed = 1, g = -11) {
  place('swoop', t - 0.439 / speed, g, { pan, speed, to: -pan })
}
function flick(t, g = -14, pan = -0.3) {
  place('paper', t - 0.49, g, { speed: 1.35, pan, to: -pan })
}
// Two-note Bao signature and the original UI transients.
bookends(place, 0, 37.5)
for (let t of [0.034, 0.166, 0.486, 0.618]) {
  play(
    t,
    0.108,
    -28,
    -0.18,
    (x, u) => (sin(2 * pi * 440 * x) + sin(2 * pi * 490 * x)) * 0.57 * sin(pi * u),
    fx,
  )
}
function bird(t, pan) {
  bend(t, 1880, 2920, 0.063, -40, pan)
  bend(t + 0.076, 2380, 1490, 0.117, -40, pan)
}
bird(2.18, 0.62)
bird(6.32, 0.53)
bird(9.56, -0.66)
bird(16.65, -0.44)
swish(3.93, 0.32, 1.24, -16)
for (let t of [4.49, 5.05]) {
  tick(t, 0, 1.15, 2.2)
  stem('blocked', t + 0.012, 0, 0.42, -4, { fade: 0.04, attack: 0.001 })
  bend(t + 0.024, 290, 135, 0.14, -23, -0.08)
}
flick(5.92, -16, 0.45)

function type(t, d, n, pan = 0) {
  for (let j = 0; j < n; j++) {
    place('type', t + (j * d) / n, 1, {
      src: [0, 0.135, 0.275, 0.435, 0.852][j % 5],
      len: 0.059,
      speed: 1.06 + noise() * 0.14,
      pan: pan + noise() * 0.14,
    })
  }
}
function bell(t, n, pan) {
  note(t, n, 0.51, -19, pan)
  note(t + 0.021, n + 12, 0.39, -29, -pan)
}
swish(11.52, 0.58, 1.14, -14)
type(11.76, 0.4, 6)
type(12.25, 0.38, 7)
type(12.75, 0.48, 9)
place('enter', 13.997 - 0.241, -1.5)
for (let [j, n] of [74, 77, 81].entries()) bell(14.55 + 0.35 * j, n, (j - 1) * 0.46)
bend(15.46, 200, 760, 0.49, -26, -0.38)
swish(16, -0.58, 0.91, -7)
for (let [j, n] of [81, 83, 86].entries()) {
  place('pop', 16.35 + 0.28 * j, -17, { speed: 1.31 + 0.12 * j, pan: 0.63 * j - 0.6 })
  note(16.38 + 0.28 * j, n, 0.21, -26, 0.63 * j - 0.6, 'pluck')
}
swish(19, 0.66, 1.52, -10)
tick(19.61, 0.03, 1.21, 2)
for (let j = 0; j < 18; j++) {
  let t = 19.68 + (Math.acos(1 - (2 * (j + 0.5)) / 18) / pi) * 0.79
  tick(t, j * 0.045 - 0.38, 0.86 + j * 0.048, -9)
  note(t, [62, 64, 65, 67, 69, 72, 74, 77, 81][j >> 1], 0.097, -31, -0.43 + j * 0.048)
}
bell(20.77, 81, 0.31)
place('folds', 21.29, 1.6, { len: 0.7, speed: 1.16 })
type(21.96, 0.91, 14, 0.23)
for (let j = 0; j < 7; j++)
  note(21.98 + 0.144 * j, [64, 65, 69, 72, 74, 76, 77][j], 0.19, -25, 0.27, 'pluck')
flick(23.46, -12, 0.35)
swish(23.91, 0.54, 1.1, -14)
tick(24.4, -0.51, 0.81, 1.5)
note(24.4, 43, 0.35, -19, -0.25, 'bass')
bell(24.93, 71, 0.26)
bell(25.22, 74, 0.43)
swish(26.51, -0.63, 1.19, -9)
play(
  26.43,
  2.91,
  -22,
  -0.86,
  (x, u) => sin(tau * (69 * x + 6 * x * x)) * sin(pi * u) ** 0.75,
  fx,
  0.84,
)
for (let j = 0; j < 14; j++) dust(26.65 + j * 0.18, 0.11, -29, -0.8 + 0.11 * j)
swish(29.42, -0.71, 0.79, -10)
tick(30.29, 0, 1.15, 3)
for (let [j, n] of [38, 57, 62, 65, 69].entries())
  note(30.43 + j * 0.018, n, 1.37, j === 0 ? -19 : -25, 0.17 * j - 0.37, 'keys')
bell(30.48, 74, -0.25)
bell(31.58, 77, 0.09)
bell(32, 81, 0.33)
swish(32.89, -0.33, 1.2, -15)
tick(33.55, 0.23, 1.28, -4)
note(33.56, 81, 0.51, -24, 0.26)
for (let [j, n] of [38, 57, 62, 65, 71, 74].entries())
  note(34.45 + j * 0.067, n, 1.24, j === 0 ? -22 : -29, 0.1 * j - 0.3, 'keys')
for (let j = 0; j < 3; j++)
  place('pop', 35.51 + 0.28 * j, -17, { speed: 1.1 + 0.24 * j, pan: 0.42 * j - 0.33 })
swish(35.05, -0.59, 1.18, -13)
swish(37.47, -0.61, 1.46, -15)

// Spot arpeggios follow the pixel path and stop one beat ahead of the tap.
for (const [j, n] of [67, 69, 71, 74, 76, 79, 81, 83, 86, 88, 86].entries()) {
  const when = 26.53 + j * 0.245,
    pan = j * 0.128 - 0.68
  note(when, n, 0.24, -27, pan, 'chip')
  note(when + 0.082, n, 0.16, -34, -pan, 'mallet')
}
const dialogue = readFileSync(path + 'dialogue.f32')
const vo = new Float32Array(dialogue.buffer, dialogue.byteOffset, dialogue.length / 4)
const result = new Float32Array(stereo.length)
for (let i = 0; i < mix.length; i++) {
  // Delay the short tonal fills only. Leave the dialogue dry and centred.
  if (i > 18002) mix[i] += mix[i - 18002] * 0.125
  const t = i / (rate * 2)
  const clickMask = 1 - 0.24 * Math.max(0, 1 - Math.abs(t - 14) / 0.16)
  result[i] = vo[i >> 1] + mix[i] * 0.84 + fx[i] * 1.1 + stereo[i] * clickMask
  if (!Number.isFinite(result[i])) throw Error('Invalid sample at ' + t)
}
const wav = path + 'mix.wav'
exec(
  'ffmpeg',
  [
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
    'alimiter=limit=0.49:attack=4:release=65:level=false:latency=true',
    '-c:a',
    'pcm_f32le',
    wav,
  ],
  { input: result },
)
if (!process.argv.includes('--mix-only')) {
  await finish({
    format: 'we-final/picture',
    dest: 'output/Ngertiin-Whos-We.mp4',
    title: 'Ngertiin — Who’s We?',
    seconds: 40,
    wav,
  })
}
