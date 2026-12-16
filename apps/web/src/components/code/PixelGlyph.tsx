// 12×12 pixel art, drawn at 2px per pixel; `#` is a lit pixel.
const GLYPHS = {
  diff: [
    '............',
    '..#####.....',
    '..#...##....',
    '..#...#.#...',
    '..#...####..',
    '..#......#..',
    '..#..#...#..',
    '..#.###..#..',
    '..#..#...#..',
    '..#......#..',
    '..#.###..#..',
    '..########..',
  ],
  folder: [
    '............',
    '............',
    '.####.......',
    '.#..#######.',
    '.#........#.',
    '.##########.',
    '.#........#.',
    '.#........#.',
    '.#........#.',
    '.#........#.',
    '.##########.',
    '............',
  ],
  commit: [
    '............',
    '............',
    '............',
    '....####....',
    '...#....#...',
    '####....####',
    '####....####',
    '...#....#...',
    '....####....',
    '............',
    '............',
    '............',
  ],
  script: [
    '............',
    '............',
    '.#..........',
    '..#.........',
    '...#........',
    '....#.......',
    '...#........',
    '..#.........',
    '.#....#####.',
    '............',
    '............',
    '............',
  ],
}

// `busy` swaps the glyph for the stepped three-pixel loader in the same 24px slot.
export function PixelGlyph({ name, busy }: { name: keyof typeof GLYPHS; busy?: boolean }) {
  if (busy) return <span className="code-px-working my-[10px]" aria-hidden="true" />

  return (
    <svg
      viewBox="0 0 12 12"
      width={24}
      height={24}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="shrink-0"
    >
      {GLYPHS[name].flatMap((row, y) =>
        Array.from(row, (cell, x) =>
          cell === '#' ? (
            <rect key={y * 12 + x} x={x} y={y} width={1} height={1} fill="currentColor" />
          ) : null,
        ),
      )}
    </svg>
  )
}
