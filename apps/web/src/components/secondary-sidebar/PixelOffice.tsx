import { memo, useEffect, useRef } from 'react'

import { isPageVisible, subscribePageVisibility } from '../../lib/pixel-avatar/page-visibility'

import { Courier, Reader, Typist } from './OfficeCharacters'

import './secondary-sidebar.css'
import type { ReactNode } from 'react'

// All parts of the room share a 60-pixel grid. The aisle is free for a Bot portrait
// or a welcoming party. A monitor has room for a closer view of the two desks.
export const PixelOffice = memo(function PixelOffice({
  layout = 'wide',
  parcel,
}: {
  layout?: 'wide' | 'profile' | 'lobby' | 'monitor'
  parcel?: ReactNode
}) {
  const roomRef = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const el = roomRef.current

    if (!el) return
    let visible = true
    const sync = () => el.toggleAttribute('data-paused', !isPageVisible() || !visible)
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting
            sync()
          })

    sync()
    observer?.observe(el)
    const unsubscribe = subscribePageVisibility(sync)

    return () => {
      observer?.disconnect()
      unsubscribe()
    }
  }, [])

  const compact = layout === 'monitor'
  // Leave headroom for the controls above the Bot's avatar.
  const room = layout === 'profile' ? '0 -14 208 74' : '0 0 208 60'

  return (
    <svg
      aria-hidden
      ref={roomRef}
      className="pixel-office block w-full overflow-hidden"
      viewBox={compact ? '0 0 96 60' : room}
      preserveAspectRatio="xMidYMax slice"
      shapeRendering="crispEdges"
    >
      <path fill="var(--office-wall)" d="M0-14h208v74H0z" />
      <path fill="var(--office-trim)" d="M0 37h208v12H0z" />
      <path fill="var(--office-floor)" d="M0 48h208v12H0z" />
      <path fill="var(--office-shadow)" d="M0 46h208v2H0zM0 55h208v1H0zM0 59h208v1H0z" />
      <path
        fill="var(--office-polish)"
        opacity=".4"
        d="M69 49h12v1H69zM106 49h19v1h-19zM120 56h17v1h-17zM41 56h12v1H41z"
      />
      <g transform={compact ? 'translate(5 0)' : 'translate(61 0)'}>
        <OfficeWindow />
      </g>
      {!compact && (
        <>
          <WallDetails />
          <Lamp x={31} />
          <Lamp x={169} />
          <Plant />
        </>
      )}
      <g transform={compact ? 'translate(-12 0)' : undefined}>
        <Typist />
        <Desk />
      </g>
      <g transform={compact ? 'translate(50 0)' : 'translate(140 0)'}>
        <Reader />
        <Desk />
      </g>
      {layout === 'wide' && <Courier parcel={parcel} />}
    </svg>
  )
})

function OfficeWindow() {
  return (
    <>
      <path fill="var(--office-shadow)" d="M-2 6h90v33H-2z" />
      <path fill="var(--office-frame)" d="M0 4h86v33H0z" />
      <path fill="var(--office-glass)" d="M2 6h82v28H2z" />
      <path fill="var(--office-horizon)" d="M2 21h82v13H2z" />
      <g className="office-day">
        <path fill="#fff6db" d="M6 14h4v-2h4v-2h5v2h3v2h3v1H6zM40 16h5v-2h6v2h4v1H40z" />
        <path fill="#ffe5a0" d="M65 9h6v1h2v2h1v6h-1v2h-2v1h-6v-1h-2v-2h-1v-6h1v-2h2z" />
      </g>
      <g className="office-night">
        <path
          fill="#ffe8af"
          d="M66 9h3v1h-2v5h1v1h1v1h5v-2h1v3h-1v1h-1v1h-7v-1h-2v-2h-1v-5h1v-2h2z"
        />
        <path
          fill="#ffefd8"
          d="M14 9h1v1h1v1h-1v1h-1v-1h-1v-1h1zM22 15h1v1h-1zM36 10h1v1h-1zM52 15h1v1h-1zM79 11h1v1h-1z"
        />
      </g>
      <path
        fill="var(--office-far)"
        d="M2 23h6v-4h7v6h4v-3h6v-6h7v8h9v-4h9v3h6v-4h5v7h9v-3h6v-5h8v16H2z"
      />
      <path
        fill="var(--office-city)"
        d="M2 27h8v-4h8v7h5v-4h5v-3h6v4h9v-2h4v4h5v-6h3v-2h1v2h3v4h5v3h9v-5h11v9H2z"
      />
      <path
        fill="var(--office-lit)"
        d="M12 25h2v1h-2zM15 25h1v1h-1zM12 28h2v1h-2zM24 28h2v2h-2zM36 29h2v1h-2zM40 29h1v1h-1zM54 25h3v1h-3zM54 28h3v1h-3zM75 27h2v1h-2zM78 30h2v1h-2z"
      />
      <path fill="var(--office-frame)" d="M27 5h2v30h-2zM57 5h2v30h-2zM1 17h84v1H1z" />
      <path fill="var(--office-trim)" d="M-2 35h90v2H-2z" />
      <path fill="var(--office-sill)" d="M-2 34h90v1H-2z" />
      <path fill="var(--office-shadow)" d="M0 37h86v2H0z" />
    </>
  )
}

function WallDetails() {
  return (
    <>
      {/* Shelves, binders and the little clock above the aisle. */}
      <path fill="var(--office-shadow)" d="M0 17h21v2H0zM0 28h18v2H0zM184 21h24v2h-24z" />
      <path fill="var(--office-frame)" d="M0 15h21v2H0zM0 26h18v2H0zM184 19h24v2h-24z" />
      <path fill="#dd8261" d="M1 6h3v9H1zM9 20h6v2H9zM195 9h3v10h-3z" />
      <path fill="#649ea3" d="M5 7h3v8H5zM9 6h4v9H9zM0 22h13v2H0zM200 11h4v8h-4z" />
      <path fill="#efb864" d="M14 8h3v2h1v3h1v2h-3v-2h-1v-3h-1zM0 24h15v2H0zM191 10h3v9h-3z" />
      <path fill="#ffeac4" d="M2 8h1v3H2zM10 8h2v3h-2zM192 12h1v3h-1zM196 11h1v4h-1z" />
      <path fill="var(--office-frame)" d="M43 6h8v1h2v2h1v8h-1v2h-2v1h-8v-1h-2v-2h-1V9h1V7h2z" />
      <path fill="#ffedcd" d="M44 8h6v1h1v1h1v6h-1v1h-1v1h-6v-1h-1v-1h-1v-6h1V9h1z" />
      <path fill="#473651" d="M46 9h1v4h3v1h-4z" />
      <path fill="var(--office-shadow)" d="M151 3h8v8h-8zM178 6h6v8h-6z" />
      <path fill="#f6bf63" d="M151 2h8v7h-8zM178 5h6v7h-6z" />
      <path fill="#d67b67" d="M181 10h6v5h-6zM154 2h2v2h-2z" />
      <path fill="#ffecbc" d="M152 5h5v1h-5zM179 7h4v1h-4z" />
    </>
  )
}

function Lamp({ x }: { x: number }) {
  return (
    <g transform={`translate(${String(x)} -2)`}>
      <path
        className="office-night"
        fill="#ffb85e"
        opacity=".13"
        d="M-6 12H6v3h2v3h2v3h2v3h2v3h2v3h2v3h2v3h2v8h-44v-8h2v-3h2v-3h2v-3h2v-3h2v-3h2v-3h2v-3h2z"
      />
      <path fill="var(--office-frame)" d="M-3 2h6v2h-6zM-1-14h2V6h3v2h2v2h2v3H-8v-3h2V8h2V6h3z" />
      <path fill="#e77952" d="M-3 7h6v2h2v1h1v1H-6v-1h1V9h2z" />
      <path fill="#ffb95f" d="M-7 11H7v1H-7zM-3 13h6v2h-6z" />
      <path fill="#fff4b7" d="M-6 12H6v1H3v1h-6v-1h-3z" />
    </g>
  )
}

function Plant() {
  return (
    <g transform="translate(199 43)">
      <path
        fill="#285451"
        d="M-1 0v-7h-4v-2h-2v-2h-1v-5h4v1h2v3h2v-7h2v-2h3v7H4v3h-2v3h2v-2h2v-2h4v5H8v2H6v1H2v4z"
      />
      <path fill="#64a66f" d="M-8-16h4v1h2v2h-3v-1h-3zM0-19h2v-2h3v2H3v3H0zM4-10h2v-2h4v2H7v2H4z" />
      <path fill="#bf6654" d="M-6-5H6v3H5v3H-5v-3h-1z" />
      <path fill="#f49b67" d="M-6-5H6v2H-6z" />
    </g>
  )
}

function Desk() {
  return (
    <>
      <path fill="var(--office-shadow)" d="M0 56h68v3H0z" />
      <path fill="var(--office-frame)" d="M2 46h63v12h-4v-7H23v7H4V48H2z" />
      <path fill="var(--office-edge)" d="M59 49h2v8h-2zM23 49h36v1H23z" />
      <path fill="var(--office-wood)" d="M6 49h15v3H6zM6 53h15v4H6zM0 43h67v4H0z" />
      <path fill="var(--office-edge)" d="M0 46h67v2H0zM7 49h13v1H7zM7 53h13v1H7z" />
      <path fill="var(--office-polish)" d="M0 43h67v1H0zM11 50h5v1h-5zM11 54h5v1h-5z" />
    </>
  )
}

// A headphone-wearing cat, paws alternating on the keyboard.
