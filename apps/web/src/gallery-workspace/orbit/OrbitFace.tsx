const shapes = {
  mochi: <circle cx="32" cy="32" r="29" fill="#50b9a7" />,
  pico: (
    <rect x="6" y="6" width="52" height="52" rx="8" transform="rotate(-17 32 32)" fill="#8860f2" />
  ),
  nori: (
    <path
      fill="#ed4797"
      d="M30 2q6 0 11 7 11-4 16 6 3 5 0 11 8 6 5 15-2 5-9 7-3 12-15 10-8 9-19 0Q8 59 7 45-6 34 9 22 12 9 21 8q4-6 9-6Z"
    />
  ),
  design: (
    <path
      fill="#3887f7"
      d="M32 0Q40 0 46 17 64 23 64 32 64 40 46 47 40 64 32 64 24 64 17 47 0 41 0 32 0 23 17 17 23 0 32 0Z"
    />
  ),
  copy: (
    <path
      fill="#5cc67d"
      d="M30 8C42-4 55 7 56 22 69 37 54 55 42 52 32 65 13 62 12 42-6 30 9-1 30 8Z"
    />
  ),
  expense: (
    <rect
      x="3"
      y="11"
      width="58"
      height="43"
      rx="21.5"
      transform="rotate(-15 32 32)"
      fill="#f47929"
    />
  ),
}

export function OrbitFace({ id, size }: { id: string; size: number }) {
  const shape = Object.hasOwn(shapes, id) ? shapes[id as keyof typeof shapes] : shapes.mochi
  const offset = id === 'mochi' || id === 'expense' ? 'translate(6 -6)' : 'translate(0 0)'

  return (
    <svg aria-hidden viewBox="0 0 64 64" height={size} width={size} className="shrink-0">
      {shape}
      <g transform={offset}>
        <g fill="#201e20" transform="rotate(-23 36 31)">
          <rect x="28" y="24" width="6.5" height="14" rx="3.25" />
          <rect x="40" y="26" width="5.5" height="13" rx="2.75" />
        </g>
      </g>
    </svg>
  )
}
