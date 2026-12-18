// Run after editing the Icon Studio presets. Keep persisted desktop IDs stable.
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import sharp from 'sharp'

import { CURATED_ICON_PRESETS } from '../src/gallery-app-icons/curated.ts'
import { renderIconSvg } from '../src/gallery-app-icons/svg.ts'

// Each crop uses the avatar scale and center offsets expressed as percentages of the tile.
const variants = {
  B1: ['mochi-sprout', 1.24, 0, 13],
  B2: ['boba-cat', 1.68, 14, 10],
  B3: ['nori-crown', 1.24, -6, 19],
  C1: ['lumi-ghost', 1.08, 0, 6],
  C2: ['momo-bunny', 1.5, -12, 1],
  C3: ['pip-bot', 1.36, 5, 19],
  D1: ['toadstool-pop', 1.46, 11, -3],
  D2: ['yuzu-bean', 1.15, -8, 14],
  D3: ['starry-cat', 1.53, -15, 14],
  E1: ['matcha-slime', 1.36, 0, 24],
  E2: ['rose-slime', 1.06, 0, 6],
  E3: ['aqua-bot', 1.64, 14, 1],
  F1: ['honey-bunny', 1.35, 0, 10],
  F2: ['lilac-love', 1.47, -12, 15],
  F3: ['mint-onigiri', 1.38, 6, 13],
}

const output = new URL('../public/app-icons/', import.meta.url)
const icons = [{ id: 'A', name: 'Ngertiin' }]
const original = new URL('../public/ngertiin.png', import.meta.url)
await sharp(fileURLToPath(original))
  .resize(206)
  .extend({ top: 25, bottom: 25, left: 25, right: 25, background: '#0000' })
  .toFile(fileURLToPath(new URL('A.png', output)))

for (const [id, [key, scale, offsetX, offsetY]] of Object.entries(variants)) {
  const preset = CURATED_ICON_PRESETS.find((item) => item.id === key)
  if (!preset) throw new Error(`Missing app icon preset: ${key}`)
  const svg = renderIconSvg({ ...preset.config, scale, offsetX, offsetY }, 1024)
  await sharp(Buffer.from(svg)).png().toFile(fileURLToPath(new URL(`${id}.png`, output)))
  icons.push({ id, name: preset.title })
}

await writeFile(
  new URL('../src/views/settings/appIcons.json', import.meta.url),
  JSON.stringify(icons, null, 2) + '\n',
)
