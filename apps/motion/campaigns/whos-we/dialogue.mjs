import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'

// Each row is a caption and one or more trims from a continuous Eleven v4 performance.
// The first trim starts at the caption. Other trims carry their own offset in seconds.
const cues = [
  [0.76, 2.94, 'Teman', 'Hey… you’re launching in an hour, right?', [0.044, 2.57, 1.116]],
  [3.0, 4.045, 'Founder', 'Yeah. Why?', [0.06, 0.724, 1.07], [0.907, 1.556, 1.07, 0.55]],
  [4.1, 5.71, 'Teman', 'I can’t even sign up.', [2.743, 4.267, 1]],
  [
    5.865,
    7.55,
    'Founder',
    'Oh. Okay, we’re on it.',
    [1.805, 2.31, 1.035],
    [2.54, 3.88, 1.055, 0.44],
  ],
  [7.655, 8.735, 'Teman', 'Wait… WE?', [4.426, 5.62, 1.04]],
  [8.765, 10.105, 'Teman', 'I thought you worked alone.', [5.772, 7.205, 1.025]],
  [10.14, 11.51, 'Founder', 'I’m the only human.', [4.026, 5.577, 1.08]],
  [35.285, 36.575, 'Teman', 'You did all that?', [7.36, 9.027, 1.16]],
  [36.61, 37.485, 'Founder', 'We did.', [5.686, 6.719, 1.045]],
]
export const lines = cues.map((c) => c.slice(0, 4))
export const hz = 48000
const out = 'build/we-final/'
mkdirSync(out, { recursive: true })
const voice = new Float32Array(hz * 40)
const poses = []
export function pcm(path, filter = 'anull', channels = 1) {
  const buf = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      path,
      '-af',
      filter,
      '-ar',
      String(hz),
      '-ac',
      String(channels),
      '-f',
      'f32le',
      '-',
    ],
    { maxBuffer: 32 * 1024 * 1024 },
  )
  return new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4)
}
for (const [time, , who, , ...edits] of cues) {
  const caller = who === 'Teman'
  const file = 'audio/cache/whos-we/' + (caller ? 'friend1' : 'founder1') + '.audio'
  const eq = caller
    ? 'highpass=f=210,lowpass=f=6450,equalizer=f=1550:t=q:w=1:g=1.8'
    : 'highpass=f=85,equalizer=f=300:t=q:w=1:g=-1.2'
  const start = Math.round(time * hz)
  const mono = new Float32Array(hz * 3)
  let last = 0
  for (const [a, b, tempo, offset = 0] of edits) {
    const samples = pcm(
      file,
      `atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS,${eq},atempo=${tempo}`,
    )
    const at = Math.round(offset * hz)
    for (let i = 0; i < samples.length; i++)
      mono[at + i] += samples[i] * Math.min(1, i / 280, (samples.length - i) / 560)
    last = at + samples.length
  }
  // Gentle soft knee for plosives. Keep the natural dynamics between words.
  let sq = 0,
    n = 0
  for (let i = 0; i < last; i += 960) {
    const q = mono.subarray(i, i + 960).reduce((x, y) => x + y * y, 0)
    if (q > 0.0096) {
      sq += q
      n += 960
    }
  }
  const gain = 10 ** ((caller ? -19.8 : -19.55) / 20) * Math.sqrt(n / sq)
  for (let i = 0; i < last; i++) voice[start + i] += 0.795 * Math.tanh((mono[i] * gain) / 0.795)
  if (!caller) {
    let previous = 0
    for (let j = Math.floor(time * 60); j < Math.ceil((time + last / hz) * 60); j++) {
      const k = j * 800 - start
      const win = mono.subarray(Math.max(0, k - 820), k + 1840)
      const level = gain * Math.sqrt(win.reduce((p, x) => p + x * x, 0) / win.length)
      const opening = Math.max(previous * 0.63, level)
      previous = opening
      if (opening > 0.018) poses.push([j, opening > 0.125 ? 3 : opening > 0.057 ? 2 : 1])
    }
  }
}
writeFileSync(out + 'dialogue.f32', voice)
writeFileSync(out + 'performance.json', JSON.stringify({ lines, poses: Object.fromEntries(poses) }))
