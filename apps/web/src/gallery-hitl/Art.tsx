export function Face({ bot }: { bot: string }) {
  const color = bot === 'Lila' ? '#b8a1f0' : bot === 'Sam' ? '#ff886e' : '#74c7a7'

  return (
    <svg className="face" viewBox="0 0 24 24" aria-hidden="true" shapeRendering="crispEdges">
      <path
        fill={color}
        d={
          bot === 'Lila'
            ? 'M3 5h3v2h3v2h6V7h3V5h3v15h-3v2H6v-2H3z'
            : bot === 'Sam'
              ? 'M6 5h12v3h3v3h2v9h-3v2h-5v-2H9v2H4v-2H1v-9h2V8h3z'
              : 'M6 2h3v6h6V2h3v6h3v3h2v8h-3v3H4v-3H1v-8h2V8h3z'
        }
      />
      <path fill="#28212b" d="M7 12h2v4H7zm8 0h2v4h-2zm-5 5h4v1h-4z" />
      <path fill="#fff" opacity=".65" d="M4 16h2v2H4zm14 0h2v2h-2z" />
    </svg>
  )
}

export function Preview({ index }: { index: number }) {
  return (
    <svg viewBox="0 0 88 54" className="preview" aria-hidden="true">
      <rect x="12" y="5" width="64" height="44" rx="5" fill="var(--paper)" stroke="var(--line)" />
      <path d="M20 14h20" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      {index === 0 ? (
        <g fill="var(--muted)">
          <rect x="19" y="21" width="18" height="20" rx="3" />
          <path
            d="M43 23h24m-24 6h20m-20 6h23m-23 6h12"
            stroke="currentColor"
            opacity=".45"
            strokeWidth="2"
          />
        </g>
      ) : index === 1 ? (
        <g fill="var(--muted)">
          {[12, 20, 15, 24, 18].map((h, i) => (
            <rect
              key={h}
              x={20 + i * 10}
              y={42 - h}
              width="7"
              height={h}
              rx="1.5"
              opacity={i % 2 ? 1 : 0.55}
            />
          ))}
        </g>
      ) : (
        <>
          <path d="M20 40l12-10 10 4 13-12 6 4 7-7v23H20z" fill="var(--muted)" opacity=".25" />
          <path
            d="M20 40l12-10 10 4 13-12 6 4 7-7"
            stroke="currentColor"
            fill="none"
            strokeWidth="3"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  )
}
