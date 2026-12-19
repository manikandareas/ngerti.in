const shapes = {
  Agent: 'M7 1h2v3h4v2h2v7h-2v2H3v-2H1V6h2V4h4zM3 6v7h10V6zM5 8h2v3H5zM9 8h2v3H9z',
  Files: 'M1 2h6v1h2v1h6v10H1zM3 4v3h2V6h2V5H6V4zM3 9v3h10V7H8v1H6v1z',
  Computer: 'M1 2h14v10H9v1h3v2H4v-2h3v-1H1zM3 4v6h10V4z',
  Goals: 'M2 1h2v1h6v1h5v7h-5V9H4v6H2zM4 4v3h6v1h3V5h-3V4z',
  Routines:
    'M5 1h6v1h2v2h2v8h-2v2h-2v1H5v-1H3v-2H1V4h2V2h2zM5 3v1H3v8h2v1h6v-1h2V4h-2V3zM7 5h2v3h2v2H7z',
  Activity: 'M1 8h3V5h2V2h2v5h2v4h1V8h4v2h-2v3h-2v2H9v-3H8V9H6V7H5v3H1z',
  Chevron: 'M2 5h3v2H2zM11 5h3v2h-3zM4 7h3v2H4zM9 7h3v2H9zM6 9h4v2H6z',
  Bell: 'M7 1h2v1h2v1h1v4h1v3h1v2H2v-2h1V7h1V3h1V2h2zM6 13h4v1H9v1H7v-1H6z',
}

export function PixelIcon({ name }: { name: keyof typeof shapes }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="currentColor"
      fillRule="evenodd"
      shapeRendering="crispEdges"
      className="shrink-0"
    >
      <path d={shapes[name]} />
    </svg>
  )
}
