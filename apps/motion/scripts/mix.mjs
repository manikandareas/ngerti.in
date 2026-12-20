import { execFileSync } from 'node:child_process'
import { finish } from './finish.mjs'
import { kit, music } from '../audio/palette.mjs'
import { cache } from '../audio/cache.mjs'
import { format, seconds } from './formats.mjs'
import { full, short } from '../campaigns/morning-routine/cues.mjs'

const score = music.find((m) => m.name === (process.env.SCORE || 'bounce'))
if (!score) throw Error('Unknown score')
const track = cache(score)
const cues = (format === 'teaser' ? short : full).filter((c) => c[0] < seconds)
const input = ['-i', track.file]
const graph = []
const refs = []
if (!track.hit) throw Error('Missing cached score ' + score.name)
const sourceDuration = Number(
  execFileSync('ffprobe', [
    '-v',
    'error',
    '-of',
    'default=nw=1:nk=1',
    '-show_entries',
    'format=duration',
    track.file,
  ]),
)
// The second take ran long. Cut on the downbeats and retain its final chord.
const cut = score.name === 'bounce' && Math.abs(sourceDuration - 38.034) < 0.1
const sections =
  cut && seconds === 20
    ? [
        [0, 8],
        [16, 8],
        [30, 4],
      ]
    : cut && seconds === 8
      ? [
          [0, 4],
          [30, 4],
        ]
      : [[0, seconds]]
for (const [index, [start, length]] of sections.entries()) {
  graph.push(
    `[0:a]atrim=start=${start + 0.016}:duration=${length},asetpts=PTS-STARTPTS,afade=t=in:d=0.005,afade=t=out:st=${length - 0.004}:d=0.004[p${index}]`,
  )
}
const parts = sections.map((_, i) => '[p' + i + ']').join('')
graph.push(
  `${parts}concat=n=${sections.length}:v=0:a=1,aresample=48000,aformat=channel_layouts=stereo,volume=-3dB,afade=t=out:st=${seconds - 0.65}:d=0.65,apad=whole_dur=${seconds},atrim=end=${seconds}[music]`,
)
refs.push('[music]')
for (const [i, [t, name, gain, speed = 1, length]] of cues.entries()) {
  const sound = cache(kit.find((j) => j.name === name))
  if (!sound.hit) throw Error('Missing cache entry ' + name)
  input.push('-i', sound.file)
  const chain = [
    'aresample=48000',
    'aformat=channel_layouts=stereo',
    'asetrate=' + Math.round(48000 * speed),
    'aresample=48000',
  ]
  if (length) chain.push('atrim=end=' + length, 'afade=t=out:st=' + (length - 0.055) + ':d=0.055')
  chain.push('volume=' + gain + 'dB')
  if (name === 'ready') chain.push('aecho=0.92:0.86:121|244|365|488:0.24|0.13|0.07|0.045')
  chain.push('adelay=' + Math.round(t * 1000) + ':all=1')
  graph.push(`[${i + 1}:a]${chain.join(',')}[fx${i}]`)
  refs.push('[fx' + i + ']')
}
graph.push(
  refs.join('') +
    'amix=inputs=' +
    refs.length +
    ':normalize=0:duration=first,afade=t=out:st=' +
    (seconds - 0.25) +
    ':d=0.25[mix]',
)
const ff = (args) =>
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args], { stdio: 'inherit' })
const wav = 'build/' + format + '-mix.wav'
ff([...input, '-filter_complex', graph.join(';'), '-map', '[mix]', '-c:a', 'pcm_f32le', wav])
const dest =
  format === 'wide' ? 'output/Ngertiin-Morning-Routine.mp4' : 'build/' + format + '-audio.mp4'
await finish({ format, seconds, wav, dest, title: 'Ngertiin — Morning Routine' })
