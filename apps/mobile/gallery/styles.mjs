import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Scanner } from '@tailwindcss/oxide'
import { compile } from 'tailwindcss'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => readFileSync(root + file, 'utf8')

// Use the mobile app's Tailwind version and generated palette, independent of workspace CSS.
export async function styles() {
  const tokens = read('src/theme/tokens.css')
  const colors = tokens.match(/@variant light \{([^}]+)\}/)[1]
  const variants = ['ios', 'android', 'dark', 'light', 'stage']
  const kit = read('global.css')
    .replace(/^@import .*$/gm, '')
    .replace('@layer components', '#root')
  const css = await compile(`
    ${read('node_modules/tailwindcss/theme.css')}
    @theme static { ${colors} }
    ${variants.map((name) => `@custom-variant ${name} (&:where(.${name}, .${name} *));`).join('\n')}
    ${tokens
      .replace(/@variant (\w+)/g, '&.$1')
      .replace('@layer theme', '@media all')
      .replace('&.stage', '& .stage')}
    ${kit}
    #root { @tailwind utilities; }
  `)
  const scan = new Scanner({
    sources: [{ base: root, pattern: '{src,app,gallery}/**/*.{ts,tsx,jsx}', negated: false }],
  })
  return css.build(scan.scan()) + read('gallery/frame.css')
}
