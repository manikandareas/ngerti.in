import { createFileTreeIconResolver, getBuiltInSpriteSheet } from '@pierre/trees'

// Same icon set as CodeTree. The tree keeps its colors inside its shadow DOM,
// so this copies its token palette (@pierre/trees style.js).
const { resolveIcon } = createFileTreeIconResolver({ set: 'complete', colored: true })

export const palette = {
  blue: 'light-dark(#1a85d4, #69b1ff)',
  cyan: 'light-dark(#1ca1c7, #68cdf2)',
  green: 'light-dark(#199f43, #5ecc71)',
  indigo: 'light-dark(#693acf, #9d6afb)',
  mauve: 'light-dark(#594c5b, #79697b)',
  orange: 'light-dark(#d47628, #ffa359)',
  pink: 'light-dark(#d32a61, #ff678d)',
  purple: 'light-dark(#a631be, #d568ea)',
  red: 'light-dark(#d52c36, #ff6762)',
  teal: 'light-dark(#17a5af, #64d1db)',
  yellow: 'light-dark(#d5a910, #ffd452)',
}
const tokenColor: Record<string, keyof typeof palette> = {
  astro: 'purple',
  babel: 'yellow',
  bash: 'green',
  biome: 'blue',
  bootstrap: 'indigo',
  browserslist: 'yellow',
  bun: 'mauve',
  c: 'blue',
  claude: 'orange',
  cpp: 'blue',
  css: 'indigo',
  database: 'purple',
  docker: 'blue',
  eslint: 'indigo',
  go: 'cyan',
  graphql: 'pink',
  html: 'orange',
  image: 'pink',
  javascript: 'yellow',
  json: 'orange',
  markdown: 'green',
  mcp: 'teal',
  npm: 'red',
  postcss: 'red',
  prettier: 'teal',
  python: 'blue',
  react: 'cyan',
  ruby: 'red',
  rust: 'orange',
  sass: 'pink',
  svelte: 'red',
  svg: 'orange',
  svgo: 'green',
  swift: 'orange',
  table: 'teal',
  tailwind: 'cyan',
  terraform: 'indigo',
  typescript: 'blue',
  vite: 'purple',
  vscode: 'blue',
  vue: 'green',
  wasm: 'indigo',
  webpack: 'blue',
  yml: 'red',
  zig: 'orange',
  zip: 'orange',
}
let sprite = false

function ensureSprite() {
  if (sprite || typeof document === 'undefined') return
  sprite = true
  const host = document.createElement('div')

  host.hidden = true
  host.innerHTML = getBuiltInSpriteSheet('complete')
  document.body.appendChild(host)
}

export function fileIcon(path: string) {
  ensureSprite()
  const icon = resolveIcon('file-tree-icon-file', path)
  const color = icon.token ? tokenColor[icon.token] : undefined

  return { icon, color }
}

/** Markup for DOM-built chips (the composer's contenteditable). Names and colors are built in, never user text. */
export function fileTypeIconHtml(path: string, size = 14) {
  const { icon, color } = fileIcon(path)

  const style = color ? ` style="color:${  palette[color]  }"` : ''
  const box = icon.viewBox ?? '0 0 16 16'

  return `<svg class="atlas-mention-icon" aria-hidden="true" width="${String(size)}" height="${String(size)}" viewBox="${box}"${style}><use href="#${icon.name}"/></svg>`
}
