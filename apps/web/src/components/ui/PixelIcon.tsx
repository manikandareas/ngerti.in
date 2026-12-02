/** A tiny pixel-art glyph: each `#` in a row is one square. */
export function PixelIcon({
  rows,
  size = 2,
  className,
}: {
  rows: string[]
  size?: number
  className?: string
}) {
  return (
    <svg
      className={className}
      width={rows[0].length * size}
      height={rows.length * size}
      viewBox={`0 0 ${String(rows[0].length)} ${String(rows.length)}`}
      shapeRendering="crispEdges"
      fill="currentColor"
      aria-hidden
    >
      {rows.flatMap((row, y) =>
        Array.from({ length: row.length }, (_, x) =>
          row[x] === '#' ? (
            <rect key={String(y * row.length + x)} x={x} y={y} width={1} height={1} />
          ) : null,
        ),
      )}
    </svg>
  )
}
