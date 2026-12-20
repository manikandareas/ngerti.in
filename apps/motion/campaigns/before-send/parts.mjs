import fs from 'node:fs'
// Bao and the three Ngertiin pixel avatars, with the approved monochrome palette.
export const defs =
  fs.readFileSync(new URL('./cast.svg', import.meta.url), 'utf8').replace(/<\/?svg[^>]*>/g, '') +
  `<linearGradient id="shade" x2="0" y2="1"><stop stop-color="#cecece"/><stop offset="1" stop-color="#fafafa"/></linearGradient><linearGradient id="wall" x2="1" y2="1"><stop stop-color="#e1e1e1"/><stop offset="1" stop-color="#fafafa"/></linearGradient><linearGradient id="carbon" x2="0.1" y2="1"><stop stop-color="#393939"/><stop offset="1" stop-color="#121212"/></linearGradient><linearGradient id="fog" x2="0" y2="1"><stop stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient><filter id="soft" x="-55%" y="-100%" width="220%" height="300%"><feGaussianBlur stdDeviation="16"/></filter><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M-1 1L1 -1M0 5L5 0M4 6L6 4" stroke="#8e8e8e" stroke-width=".85"/></pattern>`
export const ink = '#121212',
  orange = '#ff651c',
  white = '#fff',
  gray = '#606060',
  fine = '#d7d7d7'
export const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('')
export const g = (attr, k) => '<g ' + attr + '>' + k + '</g>'
export const tr = (x, y, inner, r = 0, s = 1) =>
  g('transform="translate(' + x + ' ' + y + ') rotate(' + r + ') scale(' + s + ')"', inner)
export const layer = (name, k) => g('data-k="' + name + '"', k)
export const b = (x, y, w, h, c = ink, rx = 0, extra = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" rx="${rx}" ${extra}/>`
export const p = (d, fill = ink, str = 'none', w = 1, more = '') =>
  `<path d="${d}" fill="${fill}" stroke="${str}" stroke-width="${w}" ${more}/>`
export const l = (d, c = ink, w = 2, more = '') =>
  p(d, 'none', c, w, 'stroke-linecap="round" stroke-linejoin="round" ' + more)
export const ell = (x, y, a, b, c = ink, more = '') =>
  `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${c}" ${more}/>`
export const circ = (x, y, a, c, more) => ell(x, y, a, a, c, more)
export const square = (x, y, d = 17) => b(x - d / 2, y - d / 2, d, d, orange)
export const t = (
  x,
  y,
  copy,
  s = 30,
  c = ink,
  wt = 600,
  align = 'start',
  ls = -s * 0.05,
  more = '',
) =>
  `<text x="${x}" y="${y}" fill="${c}" font-size="${s}" font-weight="${wt}" letter-spacing="${ls}" text-anchor="${align}" ${more}>${copy}</text>`
export const mid = (x, y, copy, s, c, wt, ls, more) => t(x, y, copy, s, c, wt, 'middle', ls, more)
export const lab = (x, y, copy, c = ink, s = 19, align = 'start') =>
  t(x, y, copy, s, c, 650, align, 1.5)
export const sprite = (n, x, y, s) =>
  `<use href="#${n}" x="${x}" y="${y}" width="${s}" height="${s}" shape-rendering="crispEdges"/>`
export const star = (x, y, d = 6, c = orange) =>
  tr(x, y, b(-d / 2, -2 * d, d, 4 * d, c) + b(-2 * d, -d / 2, 4 * d, d, c))
export const mouse = (x, y, size = 1, r = -8) =>
  tr(
    x,
    y,
    p('M0 0 L50 39 28 40 40 66 29 72 16 46 0 62Z', ink, white, 4, 'stroke-linejoin="round"'),
    r,
    size,
  )
export const plane = (x, y, s = 1, r = 0) =>
  tr(
    x,
    y,
    p('M-133 -20 128 -76 -27 14 -41 70Z', white, ink, 3, 'stroke-linejoin="round"') +
      p('M-42 70 -27 14 128 -76 -2 26Z', ink) +
      p('M-42 70 -4 14 26 37Z', orange, ink, 3, 'stroke-linejoin="round"') +
      p('M-13 14 128 -76 30 74Z', white, ink, 3.5, 'stroke-linejoin="round"') +
      p('M-9 15 119 -68 14 14 31 70Z', '#e5e5e5') +
      p('M-124 -19 118 -72 -32 -14Z', '#eee') +
      l('M-121 -19L-33 -13 116 -70', orange, 3),
    r,
    s,
  )
export const arrow = (x, y, span, c = orange, stroke = 9) =>
  tr(x, y, l('M0 0H' + span + 'm-25 -25l25 25 -25 25', c, stroke))
