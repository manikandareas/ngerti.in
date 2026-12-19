import type { ReactNode } from 'react'

export function Typist() {
  return (
    <>
      <path fill="var(--office-frame)" d="M15 33h14v10H15zM26 48h11v5h-4v3h6v2H23v-2h6v-3h-3z" />
      <path fill="#59658e" d="M16 34h8v9h-8z" />
      <g className="office-typing">
        <path fill="#202840" d="M19 44V27h1v-7h5v1h2v2h9v-2h2v-1h4v7h1v3h1v9h-2v5z" />
        <path fill="#489e9a" d="M21 43V23h3v1h2v1h12v-2h2v5h1v2h1v8h-2v2h-2v3z" />
        <path fill="#85dfbb" d="M24 37v-7h1v-3h3v-2h9v1h2v2h2v2h1v7h-2v2H27v-2z" />
        <path fill="#ccf3cb" d="M27 29v-2h3v-1h5v1h-4v2zM29 36h10v3H29z" />
        <path fill="#303052" d="M18 30h2v-4h2v-3h2v-2h3v-2h9v1h2v2h-3v-1h-7v2h-3v3h-2v4h2v9h-7z" />
        <path fill="#8884d6" d="M19 31h5v6h-5zM22 25h2v-2h2v-2h2v-1h7v1h-6v2h-3v2h-2v3h-2z" />
        <path fill="#e3daff" d="M20 32h2v3h-2z" />
        <path className="office-blink" fill="#18243b" d="M29 31h3v3h-3zM39 31h2v3h-2z" />
        <path fill="#18243b" d="M34 34h3v1h-1v1h-1v-1h-1z" />
        <path fill="#ee9482" d="M27 35h3v1h-3zM40 35h2v1h-2z" />
      </g>
      <path fill="#252a45" d="M30 42h32v2H30zM48 28h18v5h-1v4h-1v4h-1v2H45v-5h1v-5h1v-4h1z" />
      <path fill="#7783aa" d="M49 29h16v3h-1v4h-1v4h-1v1H46v-3h1v-4h1v-4h1z" />
      <path fill="#b0c7de" d="M49 29h16v1H49zM46 38h1v3h-1zM30 42h15v1H30z" />
      <path fill="#525880" d="M61 40h1v1H49v-1h10v-1h2z" />
      <path fill="#e0fcf1" d="M55 33h2v1h1v2h-1v1h-3v-3h1z" />
      <path className="office-paw" fill="#74c9a6" d="M33 42v-2h1v-1h4v1h1v2z" />
      <path className="office-paw" fill="#a3edc4" d="M40 42v-3h1v-1h3v1h1v3z" />
      <path
        className="office-taps"
        fill="var(--office-paper)"
        d="M46 24h-2v-3h2zM48 25v-2h2v-2h2v2h-2v2zM51 26h4v1h-4z"
      />
      {/* A steaming mug. */}
      <path fill="#a84740" d="M5 36h9v2h3v4h-3v1H5z" />
      <path fill="#ff9167" d="M5 36h9v1H5zM6 37h5v5H6zM14 39h2v2h-2z" />
      <path
        className="office-steam"
        fill="var(--office-paper)"
        d="M7 35v-2h1v-1H7v-2h1v2h1v2H8v1zM11 34v-2h1v-1h1v2h-1v1z"
      />
    </>
  )
}

function Files() {
  return (
    <>
      <path fill="#373451" d="M0 1h16v4h-1v5h2v4H0v-4h1V5H0z" />
      <path fill="#abbcce" d="M1 2h14v2H1zM2 6h12v3H2zM1 11h15v2H1z" />
      <path fill="#fff0cf" d="M1 1h14v2H1zM2 6h12v1H2zM1 11h15v1H1z" />
      <path fill="#f3a64f" d="M0 4h8v1h6v1H0zM2 9h14v1H2z" />
      <path fill="#e87467" d="M4 1h3v3H4zM10 8h2v3h-2z" />
    </>
  )
}

export function Reader() {
  return (
    <>
      <path fill="var(--office-frame)" d="M22 33h26v10H22zM29 48h11v5h-4v3h6v2H26v-2h6v-3h-3z" />
      <g className="office-puzzled">
        <path fill="#302443" d="M17 45V29h2v-3h3v-8h1v-2h4v1h2v7h5v-6h2v-2h4v1h1v9h2v3h2v16z" />
        <path fill="#9181ca" d="M19 45V30h2v-3h3v-9h3v7h9v-6h1v-1h2v9h2v3h2v15z" />
        <path fill="#cfb3fa" d="M19 36v-6h2v-3h3v-2h12v2h3v2h2v8h-3v2H21v-3z" />
        <path fill="#f9dfff" d="M22 30v-2h3v-2h7v1h-6v2h-2v1zM25 19h1v4h-1zM37 20h1v4h-1z" />
        <path fill="#f78f96" d="M20 36h4v1h-4zM35 36h4v1h-4z" />
        <path fill="#272139" d="M22 30h2v-1h2v1h-2v1h-2zM32 29h3v1h2v1h-3v-1h-2zM27 36h3v1h-3z" />
        <path className="office-blink" fill="#272139" d="M22 32h3v3h-3zM32 32h3v3h-3z" />
        <path fill="#6fdbff" d="M40 25h1v2h1v3h-3v-3h1z" />
        <path fill="#f2faff" d="M40 27h1v2h-1z" />
      </g>
      <g className="office-question">
        <path
          fill="var(--office-question)"
          d="M11 14h5v1h2v2h1v3h-2v2h-2v1h-3v-3h2v-1h2v-2h-5v2H8v-3h1v-1h2zM12 25h3v3h-3z"
        />
      </g>
      <g transform="translate(1 29)">
        <Files />
      </g>
      <path fill="#392944" d="M15 35h13v1h2v3h1v4H17v-3h-1v-2h-1z" />
      <path fill="#fff8d7" d="M16 36h11v1h2v3h1v3H18v-3h-1v-2h-1z" />
      <path fill="#948597" d="M19 38h7v1h-7zM20 40h5v1h-5z" />
      <path fill="#c2a0f2" d="M29 41h1v-1h4v3h-5zM16 40h3v3h-3z" />
    </>
  )
}

export function SproutSprite() {
  return (
    <>
      <path
        fill="#663423"
        d="M10 1h4v1h1v2h1v3h2v1h2v2h2v3h1v15h-4v-2h-2v2h-4v-2h-2v2H7v-2H5v2H1V13h1v-3h2V8h2V7h3V6h5V5h-3V4H9V2h1Z"
      />
      <path fill="#76af46" d="M10 2h4v1h1v3h-1V4h-3V3h-1Z" />
      <path fill="#d66a43" d="M2 14h20v13h-2v-2h-4v2h-2v-2h-4v2H8v-2H4v2H2Z" />
      <path
        fill="#ffa073"
        d="M2 13h1v-3h2V9h2V8h2V7h6v1h2v1h2v2h1v3h1v11h-1v-1h-4v1h-2v-1h-4v1H8v-1H4v1H2Z"
      />
      <path fill="#ffcca1" d="M3 13v-3h2V9h2V8h2V7h6v1h-5v1H8v1H6v1H5v2ZM5 14H4v2h1Z" />
      <path className="office-blink" fill="#341c27" d="M7 15h2v2H7zm8 0h2v2h-2z" />
      <path fill="#fa776e" d="M6 17h2v1H6zm10 0h2v1h-2z" />
    </>
  )
}

export function Courier({ parcel }: { parcel?: ReactNode }) {
  return (
    <g transform="translate(85 26)">
      <g className="office-errand">
        <path fill="var(--office-shadow)" d="M1 30h23v2H1z" />
        <path
          className="office-streak"
          fill="var(--office-sill)"
          d="M-7 15h5v1h-5zM-9 19h6v1h-6zM-6 23h4v1h-4z"
        />
        <g className="office-stride">
          <SproutSprite />
          {parcel ? (
            <svg x="19" y="7" width="21" height="19">
              {parcel}
            </svg>
          ) : (
            <g transform="translate(21 10)">
              <g className="office-loose-page">
                <path fill="#ffefc9" d="M3 1v-3h6v-1h6v3h-5v1z" />
                <path fill="#93a0be" d="M4 0v-1h5v1z" />
              </g>
              <Files />
            </g>
          )}
          <path fill="#693a37" d="M18 21h5v1h2v4h-7z" />
          <path fill="#ffac77" d="M19 22h4v1h1v2h-5z" />
        </g>
      </g>
    </g>
  )
}
