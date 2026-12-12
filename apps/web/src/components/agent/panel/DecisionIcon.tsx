const glyphs = {
  arrow: 'M6 2h2v2h2v2h2v2H2V6h6V4H6zm2 6h2v2H8v2H6v-2h2z',
  check: 'M11 3h2v2h-2zm-2 2h2v2H9zM7 7h2v2H7zM5 9h2v2H5zM3 7h2v2H3zM1 5h2v2H1z',
  close:
    'M2 2h2v2H2zm8 0h2v2h-2zM4 4h2v2H4zm4 0h2v2H8zM6 6h2v2H6zM4 8h2v2H4zm4 0h2v2H8zm-6 2h2v2H2zm8 0h2v2h-2z',
  question: 'M4 1h6v2h2v4h-2v1H8v2H6V7h2V6h2V3H4v2H2V3h2zm2 10h2v2H6z',
}

export function PixelIcon({ name, className }: { name: keyof typeof glyphs; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width="14"
      height="14"
      viewBox="0 0 14 14"
      shapeRendering="crispEdges"
    >
      <path fill="currentColor" d={glyphs[name]} />
    </svg>
  )
}
