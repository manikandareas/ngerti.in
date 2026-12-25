import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { bookends } from '../../components/bao-audio.mjs'
import { finish } from '../../scripts/finish.mjs'
import { filmLength as D, filmTime as at } from './clock.js'

// Everything is placed in film seconds; at() turns a moment on the cut's clock into one.
// The music is 160 BPM in D and counted in half time, so a bar is 3 s and every scene starts on one.
const hz = 48000,
  own = 'audio/cache/got-it-long/'
const music = new Float32Array(hz * D * 2),
  fx = new Float32Array(hz * D * 2)
const db = (n) => 10 ** (n / 20)
function pcm(path, filter, channels) {
  const buf = execFileSync(
    'ffmpeg',
    [
      ...['-v', 'error', '-i', path, '-af', filter, '-ar', String(hz)],
      ...['-ac', String(channels), '-f', 'f32le', '-'],
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  )
  return new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4)
}
const memo = {}
// This film's recordings are levelled to full scale. Shared ones keep the level bookends expects.
function sample(name, filter) {
  const id = name + filter
  if (memo[id]) return memo[id]
  if (existsSync(own + name + '.audio')) {
    const data = pcm(own + name + '.audio', filter, 1),
      peak = data.reduce((p, v) => Math.max(p, Math.abs(v)), 0)
    return (memo[id] = data.map((v) => v / peak))
  }
  const file = readdirSync('audio/cache').find((f) => f.startsWith(name + '-') && f.endsWith('.mp3'))
  return (memo[id] = pcm('audio/cache/' + file, filter, 1))
}
function place(name, start, level, o = {}) {
  const { src = 0, len = 999, attack = 0.001, fade = 0.016, speed = 1, pan = 0, to = pan, reverse = false, filter = 'anull' } = o,
    data = sample(name, filter),
    d = Math.min((data.length / hz - src) / speed, len),
    off = Math.round(start * hz)
  for (let i = Math.max(0, -off); i < d * hz && off + i < D * hz; i++) {
    const t = i / hz,
      lr = pan + (t / d) * (to - pan),
      from = (reverse ? d - t : t) * speed + src,
      v = (data[Math.floor(from * hz)] ?? 0) * db(level) * Math.min(1, t / attack, (d - t) / fade)
    fx[2 * (off + i)] += v * Math.sqrt(1 - lr)
    fx[2 * (off + i) + 1] += v * Math.sqrt(1 + lr)
  }
}
// Where each recording strikes, so `t` is the moment it is heard to land
const strikes = { banner: 0.19, blink: 0.05, bloom: 0.51, inhale: 0.67, open: 0.3, boing: 0.02, burst: 0.17, click: 0.03, collapse: 0.7, deal: 0.3, flight: 0.1, fold: 0.66, hop: 0.27, leaves: 0.17, letters: 0.49, pass: 0.12, place: 0.12, sprouts: 0.35, stars: 0.3, strike: 0.4, swell: 0.95, zip: 0.11 }
const hit = (name, t, level, o = {}) => place(name, t - ((strikes[name] ?? 0) - (o.src ?? 0)) / (o.speed ?? 1), level, o)
const each = (times, fn) => times.forEach((t, i) => fn(t, i))
function cue(name, start, src, d, level, { attack = 0.002, fade = 0.012, filter = 'anull' } = {}) {
  const id = name + filter + 'stereo',
    data = (memo[id] ??= pcm(own + name + '.audio', filter, 2)),
    off = Math.round(start * hz),
    from = Math.round(src * hz)
  for (let j = 0; j < d * hz && off + j < D * hz; j++) {
    const t = j / hz,
      v = db(level) * Math.min(1, t / attack, (d - t) / fade)
    for (const ch of [0, 1]) music[2 * (off + j) + ch] += v * (data[2 * (from + j) + ch] ?? 0)
  }
}
// Ten strokes a second is as fast as the ear can count
const keys = [0.22, 0.42, 0.64, 0.82, 0.94, 1.27, 1.74]
function type(from, to, level) {
  for (let i = 0, t = from; t < to; i++, t += 0.094 + 0.022 * ((i * 5) % 3))
    place('keys', t - 0.01, level, { src: keys[(i * 3) % 7] - 0.01, len: 0.085, fade: 0.02, speed: 0.95 + 0.05 * (i % 3), pan: 0.16 * ((i % 3) - 1), filter: 'highpass=f=150' })
}

// ── Music ── One backbone, dressed for each world, and out of the way for the night and for Bao
cue('score-b', 0, 0, 6, -4, { attack: 0.05 })
cue('cue-ask', 3, 0, 3, -3)
cue('score-b', 6, 6, 3, -1)
cue('score-b', 9, 9, 3, -5)
cue('cue-hand', 9, 0, 3, 3)
cue('cue-browse', 12, 0, 3, 0)
cue('score-b', 15, 15, 3, 0, { filter: 'lowpass=f=420,lowpass=f=420' })
for (let i = 0; i < 4; i++) cue('cue-code', 15 + i * 0.75, 0, 0.75, 5)
cue('cue-night', 18, 0, 1.5, -5)
cue('cue-night', 19.5, 0, 1.5, -8, { fade: 0.3 })
cue('score-b', 21, 27, 3, -1)
cue('cue-decide', 21, 0, 3, -7)
cue('score-b', 26.25, 30, 2.25, -1, { fade: 0.7 })
cue('cue-waitlist', 29.25, 0, 5.25, 1, { fade: 0.6 })
bookends(place, 0, at(13))
// The dot gets Bao's two notes as it wakes. The opening pair is not wanted again, so it falls past the end
bookends(place, D + 1, 30.75 - 0.31)

// ── Morning ──
place('morning', 0, -26, { len: 3.4, attack: 0.25, fade: 0.9 })
hit('letters', 0.62, -17, { pan: 0.15 })
each([1.16, 1.25], (t, i) => hit('leaves', t, -20, { speed: 1 + i * 0.15, pan: i * 0.4 }))
hit('collapse', 2.72, -17, { speed: 1.5, pan: -0.5 })
hit('zip', 2.86, -16, { pan: -0.5 })

// ── Just ask ──
type(at(1.79), at(2.3), -9)
type(at(2.37), at(2.78), -8)
hit('banner', at(2.62), -14, { speed: 1.2, pan: 0.3, to: -0.3 })
hit('place', at(2.9), -9, { speed: 0.85, pan: 0.4 })
hit('click', at(3.12), -5, { pan: 0.4 })
hit('burst', at(3.15), -9, { pan: 0.4, to: -0.5 })

// ── Got it ──
each([6, 6.13, 6.28], (t, i) => hit('sprouts', t, -9 - i, { speed: 0.9 + i * 0.16, pan: i * 0.4 - 0.4 }))
hit('boing', at(3.79), -9, { pan: -0.25 })
each([3.98, 4.1, 4.22], (t, i) => hit('slap', at(t), -5, { speed: 0.88 + i * 0.12, pan: i * 0.4 - 0.4 }))
place('tunnel', at(4.6) - 0.62, -7, { len: 0.62, attack: 0.3, reverse: true })

// ── Hand it off ──
each([5.06, 5.16, 5.26], (t, i) => place('slam', at(t), -9, { speed: 0.9 + i * 0.12, pan: i * 0.2 - 0.2 }))
each([5.18, 5.27, 5.36], (t, i) => hit('deal', at(t), -10, { speed: 0.9 + i * 0.12, pan: i * 0.3 - 0.4 }))
hit('click', at(5.34), -5, { pan: -0.3 })
hit('flight', at(5.5), -15, { speed: 1.4, pan: -0.4, to: 0.3 })
hit('place', at(5.92), -5, { pan: 0.2 })
each([5.64, 6.08, 6.2], (t, i) => hit('hop', at(t), -7 + i, { speed: [1.1, 0.95, 1.25][i], pan: i * 0.3 - 0.3 }))

// ── They browse ──
each([11.8, 11.88, 11.97], (t, i) => hit('banner', t, -8, { speed: 1 + i * 0.12, pan: i % 2 ? 0.8 : -0.8, to: i % 2 ? -0.8 : 0.8 }))
each([12.36, 12.46, 12.56], (t, i) => hit('deal', t, -5, { speed: 0.8 + i * 0.15, pan: i * 0.4 - 0.4 }))
each([6.93, 7.24, 7.6], (t, i) => hit('zip', at(t), -13, { pan: i % 2 ? 0.4 : -0.4 }))
each([7.02, 7.4], (t, i) => {
  hit('click', at(t), -4, { pan: i * 0.45 - 0.2 })
  place('confirm', at(t) + 0.03, -12, { speed: 1 + i * 0.1225, pan: i * 0.45 - 0.2 })
})
place('crush', at(7.7), -11, { len: 0.4, fade: 0.1, pan: 0.5, to: -0.5 })

// ── They code ──
place('data', 15.35, -23, { len: 1.3, attack: 0.2, fade: 0.4, filter: 'lowpass=f=7000' })
type(15.08, 15.6, -9)
type(15.72, 16.12, -10)
hit('strike', at(8.42), -13, { pan: -0.2, to: 0.2 })
hit('pass', at(8.93), -10, { pan: -0.4 })
hit('flight', at(9.24), -15, { speed: 1.2, pan: -0.3, to: -0.9 })

// ── Work goes on ──
place('crickets', 17.75, -28, { len: 3.4, attack: 0.5, fade: 0.5, filter: 'highpass=f=1500' })
hit('stars', 18.1, -13, { pan: -0.4, to: 0.6 })
hit('hop', at(9.86), -16, { speed: 1.2, pan: 0.4 })
place('slam', at(10.01), -8, { speed: 1.5, pan: -0.35 })
hit('place', at(10.01), -13, { speed: 0.7, pan: -0.35 })
place('snore', 19.75, -21, { src: 0.3, len: 1.1, attack: 0.1, fade: 0.2, pan: -0.4, filter: 'highpass=f=300,lowpass=f=5000' })
each([0, 0.75], (n, i) => place('ping', at(10.2) + n, -15 + i, { pan: 0.4 }))
hit('swell', 21, -11, { pan: 0.5, to: 0 })

// ── You decide ──
each([11.04, 11.18], (t, i) => hit('banner', at(t) + 0.06, -3, { speed: 1.3 + i * 0.2, pan: 0.3 }))
hit('hop', at(11.48), -11, { speed: 0.9, pan: 0.5 })
place('pen', at(11.66) - 0.03, -10, { speed: 1.6, pan: 0.1 })
hit('click', at(11.94), -3, { pan: 0.1 })
hit('fold', at(12.13), -4)
hit('flight', at(12.35), -4, { pan: -0.2, to: 0.9 })
hit('collapse', at(12.84), -8, { pan: 0, to: 0.7 })
hit('zip', at(12.9), -14, { speed: 0.9, pan: 0.5, to: -0.5 })

// ── Dusk ── Bao's two notes, the name, the team, and the dot that finishes it
const dusk = at(13)
place('crickets', dusk - 0.1, -31, { len: 3.8, attack: 0.5, fade: 0.9, filter: 'highpass=f=1500' })
hit('letters', dusk + 0.62, -15)
each([1.16, 1.25], (t, i) => hit('leaves', dusk + t, -20, { speed: 1 + i * 0.15, pan: i * 0.4 }))
each([1.22, 1.36, 1.48], (t, i) => hit('hop', dusk + t, -10, { speed: 0.9 + i * 0.16, pan: i * 0.4 - 0.4 }))
hit('place', dusk + 1.5, -5, { speed: 0.9, pan: 0.2 })
hit('boing', dusk + 1.52, -12, { speed: 1.3, pan: 0.2 })

// ── Join the waitlist ── The light opens, everything folds into the dot, and the dot opens the address
hit('bloom', 28.95, -12)
hit('inhale', 29.25, -8, { pan: 0.25 })
hit('open', 29.7, -13, { speed: 1.2, filter: 'lowpass=f=6000' })
each([30.04, 30.1, 30.16, 30.22, 30.28], (t, i) => hit('blink', t, -21, { len: 0.12, speed: 1 + i * 0.14, pan: i * 0.2 - 0.4 }))
each([32.25, 32.45, 33.75], (t, i) => hit('blink', t, -17, { len: 0.14, speed: [1.3, 1.45, 1.3][i], pan: 0.15 }))

const out = new Float32Array(music.length)
for (let i = 0; i < out.length; i++) {
  out[i] = music[i] * 0.79 + fx[i] * 1.1
  if (!Number.isFinite(out[i])) throw Error('Invalid sample at ' + i / hz / 2)
}
const wav = 'build/got-it/mix.wav'
const save = (data, path, filter) =>
  execFileSync(
    'ffmpeg',
    [
      ...['-v', 'error', '-y', '-f', 'f32le', '-ar', String(hz), '-ac', '2', '-i', '-'],
      ...['-af', filter, '-c:a', 'pcm_f32le', path],
    ],
    { input: data },
  )
save(out, wav, 'alimiter=limit=0.5:attack=4:release=65:level=false:latency=true')
if (process.argv.includes('--mix-only')) {
  save(music, 'build/got-it/music.wav', 'anull')
  save(fx, 'build/got-it/fx.wav', 'anull')
} else
  await finish({
    format: 'got-it/cut',
    dest: 'output/Ngertiin-Got-It-4.mp4',
    title: 'Ngertiin — Got it.',
    seconds: D,
    wav,
  })
