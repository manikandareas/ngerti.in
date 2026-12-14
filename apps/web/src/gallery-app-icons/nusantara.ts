import type { CuratedIconPreset, PixelSprite } from './presets.ts'

import { INK, BLUSH, spritePreset } from './spritePreset.ts'

// --- Nusantara: Indonesian-inspired originals ---

const SKIN = '#e8b07f'

const peci: PixelSprite = {
  palette: { o: INK, p: '#26262b', q: '#55555f', s: SKIN, e: INK, k: '#f08a7a' },
  rows: [
    '....oooooooo....',
    '...opqppppppo...',
    '...oppppppppo...',
    '...oppppppppo...',
    '..oooooooooooo..',
    '..osssssssssso..',
    '.osssssssssssso.',
    '.osssesssssesso.',
    '.ossksseessksso.',
    '.osssssssssssso.',
    '..osssssssssso..',
    '...oooooooooo...',
  ],
}

const blangkon: PixelSprite = {
  palette: { o: INK, b: '#7a4a24', y: '#e0b45a', d: '#4e2d14', s: SKIN, e: INK, k: '#f08a7a' },
  rows: [
    '....oooooooo....',
    '...obbybbybbo...',
    '..obybbybbybbo..',
    '..obbbbbbbbbbo..',
    '.oddddddddddddo.',
    '.oddssssssssddo.',
    '.osssssssssssso.',
    '.osssesssssesso.',
    '.ossksseessksso.',
    '.osssssssssssso.',
    '..osssssssssso..',
    '...oooooooooo...',
  ],
}

const ondel: PixelSprite = {
  palette: {
    o: '#2a0f0b',
    y: '#ffd84a',
    r: '#d93a2b',
    g: '#58b368',
    w: '#ffffff',
    e: '#2a0f0b',
    n: '#a8261b',
    m: '#1a1a1a',
  },
  rows: [
    '..y.r.g..g.r.y..',
    '..y.r.g..g.r.y..',
    '..oooooooooooo..',
    '..ogyrgyygrygo..',
    '..oooooooooooo..',
    '.orrrrrrrrrrrro.',
    '.orwwrrrrrrwwro.',
    '.orwerrrrrrewro.',
    '.orrrrrnnrrrrro.',
    '.orrmmmmmmmmrro.',
    '.orrmrrrrrrmrro.',
    '..orrrrrrrrrro..',
    '...oooooooooo...',
  ],
}

const tumpeng: PixelSprite = {
  palette: {
    o: '#3a2a10',
    y: '#ffd23f',
    h: '#fff1a8',
    e: '#3a2a10',
    k: '#ff9b6b',
    g: '#4f9d45',
    w: '#ffffff',
    r: '#e2332b',
  },
  rows: [
    '.......oo.......',
    '......oyyo......',
    '.....oyhyyo.....',
    '....oyyyyyyo....',
    '....oyeyyeyo....',
    '...oykyeeykyo...',
    '...oyyyyyyyyo...',
    '..oyyyyyyyyyyo..',
    '..oyyyyyyyyyyo..',
    '.oyyyyyyyyyyyyo.',
    'ogwwgrrggrrgwwgo',
    '.oggggggggggggo.',
    '..oooooooooooo..',
  ],
}

const kelapa: PixelSprite = {
  palette: {
    r: '#ff5f72',
    o: '#1d3324',
    w: '#fdf9ee',
    g: '#5cae4a',
    d: '#3f8a35',
    e: '#1d3324',
    k: BLUSH,
  },
  rows: [
    '..........rr....',
    '.........rr.....',
    '....oooorroo....',
    '...owwwwrwwwo...',
    '..oggggggggggo..',
    '.oggggggggggggo.',
    '.ogggeggggegggo.',
    '.oggkggeeggkggo.',
    '.oggggggggggggo.',
    '.odgggggggggggo.',
    '..oddggggggggo..',
    '...oddddddddo...',
    '....oooooooo....',
  ],
}

const gunungan: PixelSprite = {
  palette: {
    o: '#2a1208',
    y: '#e8b23a',
    r: '#b8322a',
    g: '#3f7a4a',
    e: '#2a1208',
    k: '#ff9b6b',
    b: '#6b3a1f',
  },
  rows: [
    '.......oo.......',
    '......oyyo......',
    '......oyyo......',
    '.....oyrryo.....',
    '.....oyrryo.....',
    '....oyrggryo....',
    '....oyrggryo....',
    '...oyrgyygryo...',
    '...oyreggeryo...',
    '..oyrgkeekgryo..',
    '..oyrrrrrrrryo..',
    '.oyyyyyyyyyyyyo.',
    '.obbbbbbbbbbbbo.',
    '..oooooooooooo..',
  ],
}

const batik: PixelSprite = {
  palette: { o: '#2b1a10', b: '#6b3f1d', y: '#e0b45a', c: '#f3dfbf', e: '#2b1a10', k: '#f08a7a' },
  rows: [
    '.....oooooo.....',
    '...oobybbyboo...',
    '..obyyybbyyybo..',
    '.obbybbyybbybbo.',
    '.occcccccccccco.',
    '.occcecccceccco.',
    '.occkcceecckcco.',
    'occcccccccccccco',
    'obybbyybbyybbybo',
    '.oooooooooooooo.',
  ],
}

const cendol: PixelSprite = {
  palette: {
    o: '#2b1a10',
    i: '#dff3ff',
    c: '#fbf3e4',
    g: '#6cc04a',
    e: '#2b1a10',
    k: BLUSH,
    m: '#8a4b1f',
  },
  rows: [
    '..oooooooooooo..',
    '..oiiiiiiiiiio..',
    '..occgccccgcco..',
    '..occeccccecco..',
    '..ockcceecckco..',
    '...ogcggcgcgo...',
    '...oggcggcggo...',
    '...ommmmmmmmo...',
    '....ommmmmmo....',
    '....oooooooo....',
  ],
}

export const NUSANTARA_ICON_PRESETS: readonly CuratedIconPreset[] = [
  spritePreset(
    'nusa-peci',
    'Si Peci',
    'Friendly buddy wearing a black peci',
    'Nusantara',
    peci,
    'cream',
    'radial',
  ),
  spritePreset(
    'nusa-blangkon',
    'Mas Blangkon',
    'Javanese blangkon with golden batik dots',
    'Jawa',
    blangkon,
    'espresso',
    'gradient',
  ),
  spritePreset(
    'nusa-ondel',
    'Ondel-ondel',
    'Betawi giant with a kembang kelapa crown',
    'Betawi',
    ondel,
    'butter-milk',
    'grid',
  ),
  spritePreset(
    'nusa-tumpeng',
    'Tumpeng',
    'Festive yellow rice cone with egg & chili',
    'Syukuran',
    tumpeng,
    'forest',
    'radial',
  ),
  spritePreset(
    'nusa-kelapa',
    'Kelapa Muda',
    'Young coconut with a straw, ready to sip',
    'Pantai',
    kelapa,
    'sky-milk',
    'gradient',
  ),
  spritePreset(
    'nusa-gunungan',
    'Gunungan',
    'Wayang kulit gunungan with a shy face',
    'Wayang',
    gunungan,
    'obsidian',
    'radial',
    0.76,
  ),
  spritePreset(
    'nusa-batik',
    'Batik Mochi',
    'Soft blob dressed in kawung batik',
    'Batik',
    batik,
    'peach-milk',
    'gradient',
  ),
  spritePreset(
    'nusa-cendol',
    'Es Cendol',
    'Iced cendol with gula merah at the bottom',
    'Segar',
    cendol,
    'mint-mist',
    'grid',
  ),
]
