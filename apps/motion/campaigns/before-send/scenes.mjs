import {
  ink,
  orange,
  white,
  gray,
  many,
  tr,
  layer,
  b,
  p,
  l,
  ell,
  circ,
  square,
  t,
  mid,
  lab,
  sprite,
  star,
  mouse,
  plane,
  arrow,
} from './parts.mjs'
import { city } from './city.mjs'
const W = b(0, 0, 960, 540, white)
const stroke = 'stroke="#d6d6d6" stroke-width="2"'
const knot =
  'M-35 427 C222 321 354 509 497 305 S308 172 411 303 695 329 555 171 259 293 462 257 831 246 1010 70'
const mess =
  W +
  layer(
    'ghost',
    t(-36, 32, 'Copy.  Paste.', 179, 'none', 780, 'start', -11, stroke) +
      t(118, 573, 'Copy. Paste.', 151, 'none', 780, 'start', -10, stroke),
  ) +
  layer('copy', t(44, 226, 'Copy.', 154, ink, 780, 'start', -11)) +
  layer('paste', t(493, 419, 'Paste.', 164, ink, 780, 'start', -11)) +
  layer('strand', l(knot, white, 16) + l(knot, orange, 9)) +
  layer('ptr', mouse(449, 228, 1.51, 1)) +
  layer(
    'keys',
    tr(690, 131, t(0, 0, '⌘ C', 37, ink, 650), 10) +
      tr(118, 324, t(0, 0, '⌘ V', 37, ink, 650), -13),
  )
const task =
  W +
  layer(
    'instruction',
    sprite('Bao', 55, 47, 56) +
      t(117, 88, 'Ngertiin', 37, ink, 730) +
      layer('weekday', lab(905, 84, 'MON   09:00', gray, 21, 'end')) +
      layer(
        'task',
        layer('first', t(66, 241, 'Keep the Atlas', 94, ink, 705, 'start', -5.7)) +
          layer('second', t(66, 339, 'pitch ready.', 94, ink, 705, 'start', -5.7)),
      ) +
      layer('under', l('M-20 422H306C407 422 364 367 460 367H980', orange, 7)) +
      layer('milo', sprite('Milo', 696, 162, 206) + star(873, 213, 5) + star(831, 186, 3)) +
      layer('brief', t(70, 485, 'Adapt it if the brief changes.', 32, gray, 510)) +
      layer('travel', square(630, 367, 21)),
  ) +
  layer('incoming', plane(35, 123, 0.73, 0))
const change =
  W +
  layer(
    'note',
    layer(
      'trail',
      l(
        'M-20 114C133 95 502 289 550 116 C580 15 425 63 492 147 S708 115 747 91',
        orange,
        4,
        'stroke-dasharray="10 12"',
      ),
    ) +
      layer('plane', plane(755, 123, 1.19, 0)) +
      layer(
        'letter',
        lab(73, 223, 'ATLAS    /    THU  09:14', gray, 21) +
          t(64, 333, '“We only have', 105, ink, 680, 'start', -6.7),
      ) +
      layer(
        'five',
        layer('focus', t(105, 451, 'five', 124, orange, 760, 'start', -7.8)) +
          layer('minutes', t(320, 451, 'minutes.”', 124, ink, 750, 'start', -8)),
      ),
  ) +
  layer('seam', b(109, 359, 12, 92, orange))
const arrowKey = (x, y, s) =>
  tr(
    x,
    y,
    p(
      'M-133 -88H131 Q152 -88 162 -60L194 36Q218 120 141 120H-148Q-220 120 -193 36L-164 -60Q-156 -88 -133 -88Z',
      orange,
    ) +
      p(
        'M-126 -101H124Q158 -101 167 -64L195 37Q209 100 141 103H-148Q-207 100 -195 40L-166 -66Q-155 -101 -126 -101Z',
        ink,
      ) +
      p(
        'M-121 -102H120Q150 -102 160 -70L177 14Q185 60 140 62H-142Q-187 59 -177 14L-160 -71Q-152 -102 -121 -102Z',
        'url(#carbon)',
        '#3f3f3f',
        2,
      ) +
      l('M-175 25Q-172 51 -145 52H140Q173 52 176 22', '#565656', 2) +
      l('M112 -65v40q0 8 -10 8H38m20 -18 -20 18 20 18', white, 8) +
      t(-137, 14, 'Enter', 46, white, 650, 'start', -2),
    -8,
    s,
  )
const key =
  W +
  lab(63, 72, 'THU   09:41', gray, 19) +
  layer(
    'asking',
    t(60, 158, 'Milo, can you trim the deck?', 57, ink, 610, 'start', -2.8) +
      layer('caret', b(761, 104, 5, 64, orange)),
  ) +
  ell(488, 462, 217, 21, '#0002', 'filter="url(#soft)"') +
  layer('key', arrowKey(481, 333, 1.05)) +
  layer('click', l('M709 296l34 -10 m-42 -6 21 -18 m-4 58 25 6', orange, 5))
const r = 212
const dial =
  W +
  layer(
    'face',
    lab(60, 68, 'ATLAS   /   FIRST RESPONSE TIME', gray, 19) +
      tr(
        567,
        283,
        layer(
          'ticks',
          many(120, (i) =>
            tr(
              0,
              0,
              b(
                i % 10 === 0 ? -2.5 : -1,
                -r,
                i % 10 === 0 ? 5 : 2,
                i % 10 === 0 ? 29 : i % 2 === 0 ? 18 : 11,
                i < 20 ? orange : i % 10 === 0 ? ink : '#b2b2b2',
              ),
              i * 3,
            ),
          ),
        ) +
          layer(
            'arc',
            l('M0 -243 A243 243 0 0 1 210.44 -121.5', orange, 9) + square(210.44, -121.5, 19),
          ) +
          layer('needle', l('M132 -76 203 -117', orange, 5) + square(135, -78, 12)),
      ) +
      layer(
        'num',
        t(449, 357, '2', 216, ink, 710, 'start', -14) + t(578, 350, 'min', 61, ink, 700),
      ) +
      lab(568, 410, 'NOW', gray, 18, 'middle') +
      layer(
        'pip',
        sprite('Pip', 71, 103, 216) +
          mid(182, 351, '12 min', 59, ink, 680) +
          lab(179, 398, 'BEFORE', gray, 18, 'middle') +
          arrow(272, 265, 38, orange, 5),
      ),
  ) +
  layer('hand', l('M699 207L770 166', orange, 5) + square(702, 205, 12))
const write =
  W +
  layer(
    'copyMain',
    layer(
      'edit',
      t(55, 90, 'Average time to first response', 42, '#a6a6a6', 550) +
        l('M49 77Q380 63 655 81', orange, 5),
    ) +
      layer(
        'headline',
        t(48, 253, 'Ten minutes', 132, ink, 735, 'start', -8.3) +
          layer('saved', t(48, 407, 'saved.', 186, ink, 755, 'start', -11.6)),
      ) +
      layer(
        'nori',
        layer('writer', sprite('Nori', 688, 236, 224) + star(887, 300, 4)) +
          layer(
            'pen',
            tr(
              681,
              428,
              p('M-2 0L8 -55 28 -55 18 0 5 22Z', ink) +
                p('M8 -1 L18 -55 28 -55 18 0 5 22Z', orange) +
                p('M-2 0H18L5 22Z', ink),
              28,
              1.32,
            ),
          ),
      ),
  ) +
  layer('draw', l('M59 447Q279 415 580 443L506 458', orange, 8))
const pleats = tr(
  495,
  374,
  many(24, (i) =>
    layer(
      'rib' + i,
      tr(
        0,
        0,
        p(
          'M0 0L-5 -174 9 -301 22 -282 7 -190 0 0Z',
          i === 23 || i === 15 || i === 7 ? orange : i % 2 ? '#242424' : '#e9e9e9',
          '#161616',
          1,
        ) + l('M-4 -174L18 -278', white, 0.8),
        -71 + i * 6.03,
      ),
    ),
  ),
)
const fold =
  W +
  layer(
    'paper',
    lab(60, 69, 'ATLAS   /   PITCH', gray, 19) +
      pleats +
      layer(
        'from',
        t(43, 440, '24', 158, ink, 735, 'start', -11) + lab(52, 485, 'SLIDES', gray, 20),
      ) +
      layer(
        'to',
        t(765, 435, '3', 200, orange, 735, 'start', -12) +
          lab(819, 484, 'SLIDES', ink, 20, 'middle'),
      ) +
      layer('notes', mid(487, 479, '+ speaker notes', 31, ink, 570)),
  ) +
  layer('milo', sprite('Milo', 401, 245, 182))
const clip = l(
  'M13 -4L-3 12C-18 27 -31 9 -17 -4L7 -28C18 -38 31 -25 21 -15L-5 10Q-13 16 -14 5L4 -13',
  orange,
  4,
)
const reveal =
  W +
  layer('clock', lab(892, 70, 'THU   09:41', gray, 22, 'end')) +
  layer('owner', sprite('Milo', 52, 101, 124)) +
  layer(
    'message',
    t(195, 154, 'Milo', 42, ink, 705) +
      layer('stamp', t(307, 154, '09:32', 34, ink, 620)) +
      t(194, 228, 'Five-minute pitch ready.', 54, ink, 620) +
      tr(223, 306, clip) +
      t(266, 309, 'Atlas pitch', 34, ink, 650) +
      t(449, 309, '·  3 slides + speaker notes', 30, gray, 490),
  ) +
  layer('mark', l('M286 145Q276 94 380 107 C464 117 435 178 362 174S269 132 318 114', orange, 5)) +
  layer(
    'draft',
    l('M68 375H892', '#d8d8d8', 2) +
      t(67, 462, 'Milo, can you trim the deck?', 47, ink, 510, 'start', -2.25) +
      layer('caret', b(634, 417, 4, 55, orange)) +
      circ(851, 443, 38, ink) +
      l('M851 461v-36 m-16 15 16 -16 16 16', white, 4),
  )
const human = tr(
  131,
  438,
  p(
    'M-11 -146Q-21 -160 -13 -174 Q-5 -183 7 -180Q19 -178 19 -166L23 -158L19 -157 Q21 -148 14 -147L8 -147L9 -141L1 -136L-11 -142Z',
  ) +
    p(
      'M-12 -148 L10 -143 L24 -117 L16 -77L18 -49L29 -5 L38 -2Q40 3 34 3H17L1 -46L-5 -72L-17 -42L-23 -3L-9 0Q-6 4 -12 4H-37L-34 -43L-23 -88L-28 -112Q-27 -144 -12 -148Z',
    ) +
    l('M6 -133 L37 -114 65 -129', ink, 13) +
    p('M59 -134l7 -7 13 -5 -3 5 12 -2 -4 6 -19 13Z') +
    l('M-24 -125 L-12 -98 16 -96', ink, 9) +
    l('M13 -140L31 -125', white, 2.5) +
    b(12, -172, 4, 8, orange),
  0,
  1.04,
)
const show =
  W +
  layer(
    'stage',
    ell(462, 433, 553, 19, '#f5f5f5') +
      ell(132, 446, 75, 4, '#cacaca') +
      layer('speaker', human) +
      tr(52, 47, p('M0 34L17 0 34 34H24L17 20 11 34Z') + t(41, 31, 'Atlas', 31, ink, 680)),
  ) +
  layer(
    'outcome',
    t(240, 325, '12', 173, ink, 690, 'start', -13) +
      layer('arrow', arrow(461, 262, 112, orange, 14)) +
      layer(
        'result',
        t(624, 325, '2', 201, ink, 740, 'start', -10) + t(749, 325, 'min', 66, ink, 650),
      ) +
      t(252, 395, 'Time to first response', 37, ink, 510),
  ) +
  layer(
    'aud',
    many(9, (i) => {
      const z = [1.4, 0.85, 1.16, 0.88, 1.44, 0.74, 1.19, 0.98, 1.58][i]
      return tr(
        i * 124 - 11,
        549 - (i % 2) * 10,
        p(
          'M-65 0 Q-67 -41 -18 -45 L-14 -52 Q-37 -84 -8 -96 Q29 -104 20 -63L14 -49 21 -42Q66 -38 72 0Z',
          i % 2 ? '#bbb' : ink,
        ),
        (i % 3) - 1,
        z * 0.76,
      )
    }),
  )
export const enterShot =
  ell(484, 425, 221, 25, '#0002', 'filter="url(#soft)"') +
  layer('press', arrowKey(480, 257, 1.34))
export const pointer = mouse(363, 320, 0.92, 4)
export const story = [mess, task, change, key, city, dial, write, fold, reveal, show]
