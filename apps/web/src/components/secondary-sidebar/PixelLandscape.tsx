// A small, fixed pixel grid keeps the silhouettes crisp at any sidebar width.
const pines = [
  [0, 34, 2],
  [7, 37, 1],
  [12, 34, 2],
  [19, 36, 1],
  [24, 38, 1],
  [32, 39, 1],
  [40, 41, 1],
  [126, 40, 1],
  [131, 38, 1],
  [136, 37, 2],
  [142, 35, 1],
  [147, 36, 2],
  [154, 34, 3],
  [160, 34, 2],
]

export function PixelLandscape() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 44"
      preserveAspectRatio="xMidYMid slice"
      shapeRendering="crispEdges"
      className="bot-landscape block w-full overflow-hidden"
    >
      <path fill="var(--sky)" d="M0 0h160v44H0z" />
      <path fill="var(--haze)" d="M0 14h160v30H0z" />
      <path fill="var(--horizon)" d="M0 19h160v25H0z" />
      <path
        fill="var(--sun)"
        d="M98 6h6v1h2v2h1v2h1v5h-1v2h-1v1h-2v1h-6v-1h-2v-1h-1v-2h-1v-5h1V9h1V7h2z"
      />
      <path
        fill="var(--cloud)"
        d="M6 9h8V7h4V5h9v2h4v1h6v2H6zM32 12h12v1H32zM55 4h10v1H55zM79 16h12v-1h10v2H79zM119 8h7V6h6V5h5v2h5v2h-23zM112 11h11v1h-11z"
      />
      <path
        fill="var(--far)"
        d="M0 17h8v2h6v2h8v-2h7v-2h4v-2h4v-2h6v2h3v2h3v1h4v2h5v2h5v-1h4v-2h5v-1h5v2h3v1h4v2h5v1h11v-1h7v-2h5v-2h5v-2h4v-2h5v2h5v2h4v2h8v-3h17v16H0z"
      />
      <path
        fill="var(--ridge)"
        d="M0 12h5v2h5v2h6v2h3v2h4v2h5v2h7v2h6v2h6v-2h8v-2h6v-1h5v2h4v1h6v2h6v1h8v1h12v-2h9v-2h6v-1h6v-2h7v-3h6v-2h6v-2h4v-2h5v-2h9v22H0z"
      />
      <path fill="var(--lake)" d="M0 31h160v13H0z" />
      <path
        fill="var(--sun)"
        opacity=".8"
        d="M92 31h17v1H92zM96 33h9v1h-9zM89 35h11v1H89zM103 35h5v1h-5zM94 37h12v1H94zM99 40h6v1h-6z"
      />
      <path
        fill="var(--cloud)"
        d="M51 33h18v1H51zM66 36h10v1H66zM78 41h9v1h-9zM108 38h12v1h-12zM111 33h6v1h-6z"
      />
      <g fill="var(--forest)">
        <path d="M0 28h10v2h11v2h9v2h8v2h8v2h9v2h8v1h6v3H0zM160 28h-10v2h-7v2h-6v2h-6v2h-5v2h-5v2h-7v2h-5v2h51z" />
        {pines.map(([x, y, size]) => (
          <path
            key={x}
            transform={`translate(${x} ${y}) scale(${size})`}
            d="M0 0v-2h-3v-1h1v-2h1v-1h-1v-1h1v-2h1v-3h1v3h1v2h1v1H2v1h1v2h1v1H1v2z"
          />
        ))}
        <path d="M58 10h2v1h1v-1h2v1h-1v1h-3v-1h-1zM67 7h2v1h1V7h2v1h-1v1h-3V8h-1z" />
      </g>
    </svg>
  )
}
