import { encode } from 'uqr'

/** Dark on white in both themes, so any phone camera reads it. */
export function QrCode({
  text,
  label,
  className = 'h-[144px] w-[144px]',
}: {
  text: string
  label: string
  className?: string
}) {
  const { size, data } = encode(text, { border: 2 })

  return (
    <svg
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      className={`shrink-0 rounded-md bg-white ${className}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
    >
      {data.flatMap((row, y) =>
        row.map((dark, x) =>
          dark ? <rect key={`${String(x)}-${String(y)}`} x={x} y={y} width={1} height={1} /> : null,
        ),
      )}
    </svg>
  )
}
