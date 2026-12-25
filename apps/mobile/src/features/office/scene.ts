// The office rooms as boxes on a 100 by 100 pixel grid, ported from the approved prototype.
export type Box = readonly [x: number, y: number, w: number, h: number]
export type RoomKind = 'study' | 'cloud' | 'server'

const day = {
  wall: '#ffe4bb',
  trim: '#d19e78',
  frame: '#574252',
  glass: '#93d8e7',
  horizon: '#ffedc9',
  far: '#92bfc7',
  city: '#6395a9',
  sill: '#fff2ce',
  floor: '#f1bb80',
  shadow: '#b47b68',
  wood: '#dc8957',
  polish: '#ffeeb2',
  edge: '#a3574c',
  paper: '#a65541',
}

type Ink = keyof typeof day
const night: Record<Ink, string> = {
  wall: '#323652',
  trim: '#484766',
  frame: '#1c203b',
  glass: '#323b75',
  horizon: '#976280',
  far: '#535680',
  city: '#262d54',
  sill: '#9693bb',
  floor: '#545175',
  shadow: '#282842',
  wood: '#a86156',
  polish: '#f5af74',
  edge: '#693f50',
  paper: '#fff3c7',
}

/** `when` limits a part to Paper or Ink; `moves` names the motion it follows. */
export type Part = {
  color: Ink | `#${string}`
  boxes: readonly Box[]
  when?: 'day' | 'night'
  moves?: 'led' | 'late' | 'drift' | 'slow'
}

export const inks = { day, night }

export function pathOf(boxes: readonly Box[]): string {
  return boxes
    .map(([x, y, w, h]) => `M${String(x)} ${String(y)}h${String(w)}v${String(h)}h-${String(w)}z`)
    .join('')
}

const shell: Part[] = [
  { color: 'wall', boxes: [[-40, 0, 180, 70]] },
  { color: 'trim', boxes: [[-40, 62, 180, 6]] },
  { color: 'floor', boxes: [[-40, 68, 180, 40]] },
  {
    color: 'shadow',
    boxes: [
      [-40, 67, 180, 1],
      [-40, 78, 180, 1],
      [-40, 91, 180, 1],
    ],
  },
  {
    color: 'polish',
    boxes: [
      [8, 73, 15, 1],
      [60, 72, 21, 1],
      [34, 84, 18, 1],
      [78, 86, 13, 1],
    ],
  },
]

const sky = ([x, y, w, h]: Box): Part[] => [
  { color: 'frame', boxes: [[x - 2, y - 2, w + 4, h + 4]] },
  { color: 'glass', boxes: [[x, y, w, h]] },
  { color: 'horizon', boxes: [[x, y + h - 8, w, 8]] },
  {
    color: '#fff6db',
    when: 'day',
    boxes: [
      [x + 4, y + 5, 11, 2],
      [x + 7, y + 3, 5, 2],
      [x + w - 15, y + 9, 10, 2],
      [x + w - 12, y + 7, 5, 2],
    ],
  },
  {
    color: '#ffefd8',
    when: 'night',
    boxes: [
      [x + 5, y + 4, 1, 1],
      [x + 14, y + 8, 1, 1],
      [x + 23, y + 3, 1, 1],
      [x + w - 6, y + 9, 1, 1],
    ],
  },
  {
    color: '#ffe8af',
    when: 'night',
    boxes: [
      [x + w - 12, y + 3, 4, 1],
      [x + w - 13, y + 4, 2, 4],
      [x + w - 12, y + 8, 5, 1],
    ],
  },
]

const study: Part[] = [
  ...sky([31, 27, 38, 27]),
  {
    color: 'far',
    boxes: [
      [31, 45, 8, 9],
      [39, 41, 6, 13],
      [45, 47, 9, 7],
      [54, 43, 7, 11],
      [61, 46, 8, 8],
    ],
  },
  {
    color: 'city',
    boxes: [
      [33, 49, 7, 5],
      [42, 46, 5, 8],
      [51, 50, 9, 4],
      [62, 48, 5, 6],
    ],
  },
  {
    color: 'frame',
    boxes: [
      [49, 27, 2, 27],
      [31, 39, 38, 1],
    ],
  },
  { color: 'sill', boxes: [[28, 56, 44, 2]] },
  {
    color: 'frame',
    boxes: [
      [3, 42, 21, 2],
      [78, 36, 19, 2],
    ],
  },
  {
    color: '#dd8261',
    boxes: [
      [4, 33, 3, 9],
      [85, 28, 3, 8],
    ],
  },
  {
    color: '#649ea3',
    boxes: [
      [8, 35, 4, 7],
      [80, 27, 4, 9],
    ],
  },
  {
    color: '#efb864',
    boxes: [
      [13, 32, 3, 10],
      [90, 30, 5, 6],
    ],
  },
  {
    color: '#64a66f',
    boxes: [
      [18, 36, 5, 3],
      [19, 34, 2, 2],
    ],
  },
  { color: '#bf6654', boxes: [[19, 39, 3, 3]] },
]

const cloud: Part[] = [
  ...sky([8, 24, 84, 33]),
  {
    color: 'sill',
    moves: 'drift',
    boxes: [
      [14, 44, 26, 4],
      [18, 41, 15, 3],
      [22, 39, 7, 2],
    ],
  },
  {
    color: 'sill',
    moves: 'slow',
    boxes: [
      [56, 49, 30, 4],
      [62, 46, 17, 3],
      [67, 44, 7, 2],
    ],
  },
  {
    color: 'frame',
    boxes: [
      [35, 24, 2, 33],
      [63, 24, 2, 33],
    ],
  },
  { color: 'sill', boxes: [[5, 59, 90, 2]] },
]

const racks = [5, 25, 57, 77]
const server: Part[] = [
  { color: 'shadow', boxes: racks.map((x): Box => [x + 1, 24, 18, 42]) },
  { color: '#2c2b3d', boxes: racks.map((x): Box => [x, 22, 18, 42]) },
  {
    color: '#454560',
    boxes: racks.flatMap((x) => [26, 33, 40, 47, 54].map((y): Box => [x + 2, y, 14, 5])),
  },
  {
    color: '#96edb9',
    moves: 'led',
    boxes: racks.flatMap((x) => [28, 42, 56].map((y): Box => [x + 4, y, 1, 1])),
  },
  {
    color: '#ffcc81',
    moves: 'late',
    boxes: racks.flatMap((x) => [35, 49].map((y): Box => [x + 6, y, 1, 1])),
  },
  { color: 'frame', boxes: [[45, 26, 10, 10]] },
  { color: 'paper', boxes: [[46, 27, 8, 8]] },
  {
    color: 'frame',
    boxes: [
      [49, 28, 1, 4],
      [50, 31, 3, 1],
    ],
  },
]

export const rooms: Record<RoomKind, readonly Part[]> = {
  study: [...shell, ...study],
  cloud: [...shell, ...cloud],
  server: [...shell, ...server],
}

/** A desk on its own 38 by 17 grid. Its screen light is green while the Bot works. */
export const desk = (busy: boolean): readonly Part[] => [
  { color: '#2c2b3d', boxes: [[12, 0, 14, 8]] },
  { color: '#6d6c86', boxes: [[13, 1, 12, 6]] },
  { color: busy ? '#96edb9' : '#454560', moves: busy ? 'led' : undefined, boxes: [[18, 3, 2, 2]] },
  { color: 'polish', boxes: [[0, 8, 38, 1]] },
  {
    color: 'wood',
    boxes: [
      [0, 9, 38, 2],
      [3, 12, 32, 3],
    ],
  },
  {
    color: 'edge',
    boxes: [
      [0, 11, 38, 1],
      [3, 15, 3, 2],
      [32, 15, 3, 2],
    ],
  },
]
