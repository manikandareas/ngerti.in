import {
  ink,
  orange,
  white,
  many,
  g,
  tr,
  layer,
  b,
  p,
  l,
  ell,
  circ,
  square,
  sprite,
  star,
  plane,
} from './parts.mjs'
const round = (n) => Math.round(n * 10) / 10
const iso = (x, y, w, h, d = 0, extra = '', shade = '#dedede', border = '#222', stroke = 1.4) => {
  const face = 'M' + -w + ' 0 0 ' + w / 2 + ' ' + w + ' 0 0 -' + w / 2 + 'Z'
  return tr(
    x,
    y,
    p(
      'M' +
        -w +
        ' 0 0 ' +
        w / 2 +
        ' ' +
        w +
        ' 0 ' +
        (w + h * 0.45) +
        ' ' +
        -h * 0.225 +
        ' ' +
        h * 0.45 +
        ' ' +
        (w / 2 - h * 0.225) +
        'Z',
      '#e9e9e9',
    ) +
      p('M' + -w + ' 0v-' + h + 'l' + w + ' ' + w / 2 + 'v' + h + 'Z', white, border, stroke) +
      p('M0 ' + w / 2 + 'v-' + h + 'l' + w + ' -' + w / 2 + 'v' + h + 'Z', shade, border, stroke) +
      g(
        'transform="matrix(1 .5 0 1 ' + -w + ' ' + -h + ')"',
        d === 1
          ? many(Math.floor((h - 8) / 12), (i) =>
              b(5, 7 + 12 * i, w - 10, 5, i === 2 ? orange : '#333'),
            )
          : d === 2
            ? many(Math.floor((w - 8) / 11), (i) => b(7 + i * 11, 8, 4, h - 16, ink))
            : d === 3
              ? many(Math.floor((h - 5) / 12), (j) =>
                  many(Math.floor((w - 6) / 11), (i) =>
                    b(6 + i * 11, 6 + 12 * j, 6, 6, (i + 2 * j) % 7 === 0 ? ink : '#cecece'),
                  ),
                )
              : '',
      ) +
      g(
        'transform="matrix(1 -.5 0 1 0 ' + (w / 2 - h) + ')"',
        d === 1
          ? many(Math.floor((h - 8) / 12), (i) => b(0, 7 + 12 * i, w - 6, 5, '#aaa'))
          : d === 2
            ? many(Math.floor((h - 8) / 12), (i) => b(5, 6 + 12 * i, w - 10, 3, '#eee'))
            : d === 3
              ? many(Math.floor((w - 7) / 13), (j) => b(5 + j * 13, 6, 5, h - 12, '#888'))
              : '',
      ) +
      tr(0, -h, p(face, white, border, stroke) + extra),
  )
}
const tree = (x, y, s = 1) =>
  tr(
    x,
    y,
    ell(5, 0, 14, 5, '#dbdbdb') +
      b(-1.5, -18, 3, 18) +
      p('M-10 -23L0 -46 10 -23Z', white, ink, 1.6) +
      p('M-12 -12L-4 -29 5 -29 12 -12Z', white, ink, 1.5) +
      p('M0 -44 10 -23H7L12 -12H0Z', ink),
    0,
    s,
  )
const dot = (x, y) => tr(x, y, ell(8, 4, 9, 3, '#cfcfcf') + b(-2, -6, 6, 12) + circ(1, -10, 4, ink))
const ant = l('M-8 0H8 M0 0V-40', ink, 2) + square(0, -40, 7)
const cloud = (x, y, s = 1) =>
  tr(x, y, l('M-45 0H52M-24 -9h47M-32 -4h75M-4 -14h15', '#bcbcbc', 2.2), 0, s)
const base =
  b(0, 0, 960, 540, white) +
  g(
    'opacity=".48"',
    many(20, (i) =>
      l('M-10 ' + (i * 37 - 210) + 'l993 496.5 M-10 ' + (i * 37 + 245) + 'l994 -497', '#ddd', 1.2),
    ),
  ) +
  b(0, 0, 960, 270, 'url(#fog)') +
  cloud(245, 72, 0.8) +
  cloud(791, 68, 0.75)
const district =
  iso(-6, 257, 57, 171, 1) +
  iso(142, 204, 60, 115, 3, ant) +
  iso(285, 232, 51, 85, 1, '', '#3c3c3c') +
  iso(407, 191, 42, 129, 2, '', '#999') +
  iso(527, 212, 65, 72, 3) +
  iso(638, 161, 46, 85, 1) +
  iso(863, 187, 80, 131, 2, ant, '#aaa') +
  iso(978, 271, 68, 124, 3) +
  iso(371, 275, 57, 58, 2) +
  iso(610, 264, 53, 111, 3) +
  iso(31, 354, 56, 91, 2) +
  iso(812, 232, 51, 48, 1)
const grounds =
  [
    [232, 210],
    [220, 217],
    [238, 226],
    [328, 164],
    [355, 178],
    [730, 204],
    [768, 208],
    [721, 183],
    [466, 258],
    [84, 281],
    [110, 269],
    [552, 287],
    [915, 275],
    [686, 259],
    [662, 251],
    [298, 293],
    [321, 307],
  ]
    .map(([x, y], i) => tree(x, y, 0.66 + (i % 4) * 0.135))
    .join('') +
  [
    [312, 257],
    [328, 267],
    [484, 277],
    [755, 217],
    [169, 274],
    [187, 263],
    [553, 302],
  ]
    .map(([x, y]) => dot(x, y))
    .join('')
export const bridge =
  'M-20 423 L231 298 Q270 278 310 298 L456 371 Q493 390 532 371 L770 252 Q806 234 846 254 L984 323'
const supports = [
  [91, 367],
  [204, 311],
  [325, 305],
  [423, 354],
  [598, 338],
  [708, 283],
  [864, 263],
  [944, 303],
]
  .map(([x, y]) =>
    tr(
      x,
      y,
      ell(0, 45, 12, 4, '#d8d8d8') +
        b(-5, 0, 10, 45, white, 0, 'stroke="#151515" stroke-width="1.6"') +
        b(0, 0, 5, 45, ink),
    ),
  )
  .join('')
const track =
  tr(0, 41, l(bridge, '#e2e2e2', 37)) +
  supports +
  tr(0, 7, l(bridge, ink, 35)) +
  l(bridge, ink, 36) +
  l(bridge, white, 33) +
  l(bridge, orange, 22) +
  l(bridge, '#fff', 2, 'stroke-dasharray="10 14"')
const front =
  iso(69, 530, 116, 46, 3) +
  iso(227, 474, 80, 100, 1, '', '#303030') +
  iso(364, 522, 57, 77, 2) +
  iso(708, 488, 76, 117, 2, '', '#555') +
  iso(821, 386, 62, 62, 3) +
  iso(864, 550, 86, 103, 1) +
  iso(995, 476, 95, 132, 2) +
  [
    [128, 429],
    [134, 413],
    [607, 476],
    [625, 454],
    [602, 436],
    [589, 446],
    [933, 384],
    [117, 539],
    [745, 544],
    [561, 498],
    [542, 510],
    [541, 435],
    [410, 430],
  ]
    .map(([x, y], i) => tree(x, y, 1 + (i % 4) * 0.15))
    .join('') +
  dot(483, 451) +
  dot(503, 464) +
  dot(460, 439)
const worker = (name, x, y, s) =>
  tr(
    x,
    y,
    ell(0, -4, s * 0.21, s * 0.052, '#bbb') + layer(name, sprite(name, -s * 0.5, -s * 0.92, s)),
  )
const air =
  layer('mail', plane(704, 64, 0.39, -1)) + star(357, 89, 3) + star(764, 115, 4) + star(193, 49, 3)
export const city =
  base +
  layer('far', district + grounds + worker('Milo', 528, 139, 135)) +
  air +
  layer('track', track) +
  layer(
    'parcel',
    tr(
      493,
      371,
      p('M-15 -19 0 -27 15 -19 15 -5 0 3 -15 -5Z', ink, white, 2) +
        p('M-13 -18 0 -24 12 -18 0 -11Z', orange) +
        p('M12 -15 1 -10 1 0 12 -6Z', '#ff9d6c') +
        l('M-3 -37l-3 -13m17 14 6 -10 M-15 -30l-8 -7', orange, 3),
    ),
  ) +
  layer('near', front + worker('Pip', 224, 371, 153) + worker('Nori', 707, 367, 127))
