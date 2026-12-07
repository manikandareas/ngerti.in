import type { CuratedIconPreset, IconConfig, PixelSprite } from './presets.ts'

// Hand-drawn 16×16 sprites, independent of the pixel-avatar engine.
// Each char is one chunky pixel; '.' (or any char missing from the palette) is transparent.

const INK = '#2b211c'
const BLUSH = '#ff8fa3'

const purin: PixelSprite = {
  palette: { o: INK, c: '#a8571e', h: '#ffd9a8', y: '#ffd36b', w: '#fff4c2', e: INK, k: BLUSH, p: '#e8eef5' },
  rows: [
    '.....oooooo.....',
    '....occcccco....',
    '...occhhcccco...',
    '..ocyccyyccyco..',
    '..oywyyyyyyyyo..',
    '..oyyeyyyyeyyo..',
    '..oykyyeeyykyo..',
    '.oyyyyyyyyyyyyo.',
    '.oyyyyyyyyyyyyo.',
    'oppppppppppppppo',
    '.oooooooooooooo.',
  ],
}

const kaeru: PixelSprite = {
  palette: { o: '#1d3324', w: '#ffffff', e: '#1d3324', g: '#7ccf6a', l: '#d9f5b8', k: BLUSH },
  rows: [
    '..ooo......ooo..',
    '.owwwo....owwwo.',
    '.owewoooooowewo.',
    '.ogwwggggggwwgo.',
    'oggggggggggggggo',
    'ogkggoggggoggkgo',
    'ogggggoooogggggo',
    '.oggllllllllggo.',
    '.oggllllllllggo.',
    '..oggggggggggo..',
    '.oggo.oooo.oggo.',
    '.oooo......oooo.',
  ],
}

const idea: PixelSprite = {
  palette: { r: '#fff3a8', o: '#3a2e14', y: '#ffd84a', h: '#fffbe0', e: '#3a2e14', k: '#ff9b6b', s: '#c9ced6', d: '#8e96a3' },
  rows: [
    '.......rr.......',
    '..r..oooooo..r..',
    '....oyyyyyyo....',
    '...oyhyyyyyyo...',
    '..oyhyyyyyyyyo..',
    'rroyyeyyyyeyyorr',
    '..oykyyeeyykyo..',
    '..oyyyyyyyyyyo..',
    '...oyyyyyyyyo...',
    '....oyyyyyyo....',
    '....osssssso....',
    '....oddddddo....',
    '....osssssso....',
    '.....oooooo.....',
  ],
}

const dango: PixelSprite = {
  palette: { t: '#c89b62', o: '#3b2a2a', p: '#ffadc6', h: '#ffe3ec', w: '#fffaf2', e: '#3b2a2a', k: BLUSH, g: '#9fd88a' },
  rows: [
    '.......tt.......',
    '.....oooooo.....',
    '....ophppppo....',
    '....oppppppo....',
    '.....oooooo.....',
    '....owewwewo....',
    '....okweewko....',
    '.....oooooo.....',
    '....oghggggo....',
    '....oggggggo....',
    '.....oooooo.....',
    '.......tt.......',
    '.......tt.......',
  ],
}

const floppy: PixelSprite = {
  palette: { o: '#14213d', b: '#4a7bd8', s: '#d6dce6', d: '#6b7689', l: '#fdfcf7', e: '#14213d', k: BLUSH },
  rows: [
    '.ooooooooooooo..',
    '.obbssssssssbbo.',
    '.obbssddssssbbo.',
    '.obbssddssssbbo.',
    '.obbssssssssbbo.',
    '.obbbbbbbbbbbbo.',
    '.obllllllllllbo.',
    '.obllellllellbo.',
    '.oblklleellklbo.',
    '.obllllllllllbo.',
    '.obllllllllllbo.',
    '.oooooooooooooo.',
  ],
}

const ichigo: PixelSprite = {
  palette: { o: '#3d1420', g: '#5fbf5a', r: '#ff5f72', h: '#ffc2c9', s: '#ffe08a', e: '#3d1420', k: '#ffb0bb' },
  rows: [
    '......oggo......',
    '....oggggggo....',
    '..oorrggggrroo..',
    '.orrrrrrrrrrrro.',
    '.orhrsrrrrsrrro.',
    '.orrrerrrrerrro.',
    '.orrkrreerrkrro.',
    '..orsrrrrrrsro..',
    '..orrrrsrrrrro..',
    '...orrrrrrrro...',
    '....orrsrrro....',
    '.....orrrro.....',
    '......oooo......',
  ],
}

const chatty: PixelSprite = {
  palette: { o: '#2a1d36', w: '#f6efff', h: '#ffffff', e: '#2a1d36', k: BLUSH },
  rows: [
    '..oooooooooooo..',
    '.owwwwwwwwwwwwo.',
    'owhwwwwwwwwwwwwo',
    'owwwwwwwwwwwwwwo',
    'owwwewwwwwwewwwo',
    'owwewewwwwewewwo',
    'owwkwwweewwwkwwo',
    'owwwwwwwwwwwwwwo',
    '.owwwwwwwwwwwwo.',
    '..owwooooooooo..',
    '..owo...........',
    '..oo............',
  ],
}

const kopi: PixelSprite = {
  palette: { s: '#ffffff', o: '#2b1a12', c: '#6b3a1f', w: '#fff7ee', e: '#2b1a12', k: BLUSH, p: '#e6d6c4' },
  rows: [
    '....s..s..s.....',
    '.....s..s..s....',
    '....s..s..s.....',
    '.oooooooooooo...',
    '.occcccccccco...',
    '.owwwwwwwwwwoo..',
    '.owwewwwwewwo.o.',
    '.owkwweewwkwo.o.',
    '.owwwwwwwwwwoo..',
    '..owwwwwwwwo....',
    '...oooooooo.....',
    'oppppppppppppo..',
    '.oooooooooooo...',
  ],
}

function spritePreset(
  id: string,
  title: string,
  tagline: string,
  badge: string,
  sprite: PixelSprite,
  backdropId: string,
  backdropStyle: IconConfig['backdropStyle'],
  scale = 0.72,
): CuratedIconPreset {
  return {
    id,
    title,
    tagline,
    badge,
    config: {
      // Avatar is only a fallback for name/editor controls; the sprite is what renders.
      avatar: {
        name: title,
        seed: id,
        shape: 'round',
        color: 'mint',
        face: 'happy',
        animation: 'idle',
        accessory: 'none',
        blush: true,
        outline: true,
      },
      sprite,
      backdropId,
      backdropStyle,
      frame: 'squircle',
      scale,
      offsetY: 1,
      shadow: true,
      gloss: true,
    },
  }
}

export const SPRITE_ICON_PRESETS: readonly CuratedIconPreset[] = [
  spritePreset('sprite-purin', 'Purin Pudding', 'Wobbly caramel pudding with rosy cheeks', 'Sweet', purin, 'butter-milk', 'radial'),
  spritePreset('sprite-kaeru', 'Kaeru Frog', 'Goggle-eyed frog with a tiny smile', 'Goofy', kaeru, 'forest', 'grid'),
  spritePreset('sprite-idea', 'Ide Bulb', 'Glowing lightbulb — the moment it clicks', 'Ngerti', idea, 'midnight', 'radial'),
  spritePreset('sprite-dango', 'Dango Trio', 'Sakura, mochi & matcha on one stick', 'Snack', dango, 'rose-milk', 'gradient', 0.78),
  spritePreset('sprite-floppy', 'Floppy Pal', 'Retro save-disk with a happy label', 'Retro', floppy, 'sky-milk', 'grid'),
  spritePreset('sprite-ichigo', 'Ichigo', 'Shy strawberry with golden seeds', 'Fresh', ichigo, 'cream', 'gradient'),
  spritePreset('sprite-chatty', 'Chatty Bubble', 'Smiling speech bubble, made for chat', 'Brand', chatty, 'plum', 'radial'),
  spritePreset('sprite-kopi', 'Kopi Cup', 'Steaming coffee cup for late-night thinking', 'Cozy', kopi, 'espresso', 'gradient'),
]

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
  palette: { o: '#2a0f0b', y: '#ffd84a', r: '#d93a2b', g: '#58b368', w: '#ffffff', e: '#2a0f0b', n: '#a8261b', m: '#1a1a1a' },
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
  palette: { o: '#3a2a10', y: '#ffd23f', h: '#fff1a8', e: '#3a2a10', k: '#ff9b6b', g: '#4f9d45', w: '#ffffff', r: '#e2332b' },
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
  palette: { r: '#ff5f72', o: '#1d3324', w: '#fdf9ee', g: '#5cae4a', d: '#3f8a35', e: '#1d3324', k: BLUSH },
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
  palette: { o: '#2a1208', y: '#e8b23a', r: '#b8322a', g: '#3f7a4a', e: '#2a1208', k: '#ff9b6b', b: '#6b3a1f' },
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
  palette: { o: '#2b1a10', i: '#dff3ff', c: '#fbf3e4', g: '#6cc04a', e: '#2b1a10', k: BLUSH, m: '#8a4b1f' },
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
  spritePreset('nusa-peci', 'Si Peci', 'Friendly buddy wearing a black peci', 'Nusantara', peci, 'cream', 'radial'),
  spritePreset('nusa-blangkon', 'Mas Blangkon', 'Javanese blangkon with golden batik dots', 'Jawa', blangkon, 'espresso', 'gradient'),
  spritePreset('nusa-ondel', 'Ondel-ondel', 'Betawi giant with a kembang kelapa crown', 'Betawi', ondel, 'butter-milk', 'grid'),
  spritePreset('nusa-tumpeng', 'Tumpeng', 'Festive yellow rice cone with egg & chili', 'Syukuran', tumpeng, 'forest', 'radial'),
  spritePreset('nusa-kelapa', 'Kelapa Muda', 'Young coconut with a straw, ready to sip', 'Pantai', kelapa, 'sky-milk', 'gradient'),
  spritePreset('nusa-gunungan', 'Gunungan', 'Wayang kulit gunungan with a shy face', 'Wayang', gunungan, 'obsidian', 'radial', 0.76),
  spritePreset('nusa-batik', 'Batik Mochi', 'Soft blob dressed in kawung batik', 'Batik', batik, 'peach-milk', 'gradient'),
  spritePreset('nusa-cendol', 'Es Cendol', 'Iced cendol with gula merah at the bottom', 'Segar', cendol, 'mint-mist', 'grid'),
]
