import { avatarColors } from '../../../../../packages/pixel-avatar/palette'

const { butter, lavender, melon, mint, oat, pearl, sky } = avatarColors
const outline = '#49394b'

const illustrations = {
  boards: (
    <>
      <path fill={outline} d="M2 2h12v1h1v9h-1v1h-1v2h-2v-2H5v2H3v-2H2v-1H1V3h1z" />
      <path fill={oat.shade} d="M2 3h12v9H2z" />
      <path fill={oat.light} d="M2 3h12v1H3v7H2z" />
      <path fill={oat.base} d="M3 5h10v6H3z" />
      <path fill={butter.light} d="M2 11h12v1H2z" />
      <path fill={oat.shade} d="M4 6h4v4H4zm5 0h3v3H9z" />
      <path fill={pearl.light} d="M4 5h4v4H4z" />
      <path fill={melon.shade} d="M5 4h2v2H5z" />
      <path fill={sky.light} d="M9 5h3v3H9z" />
      <path fill={sky.shade} d="M10 4h1v2h-1z" />
    </>
  ),
  code: (
    <>
      <path fill={outline} d="M2 1h12v1h1v10h-1v1h-3v1h1v1H4v-1h1v-1H2v-1H1V2h1z" />
      <path fill={lavender.shade} d="M2 2h12v10H2zm4 11h4v1H6z" />
      <path fill={lavender.light} d="M2 2h12v9H2z" />
      <path fill={lavender.base} d="M13 3h1v8h-1z" />
      <path fill="#2c2948" d="M3 3h10v7H3z" />
      <path
        fill={mint.light}
        d="M5 4h1v1H5zm1 1h1v1H6zm1 1h1v1H7zM6 7h1v1H6zM5 8h1v1H5zm3 0h3v1H8z"
      />
      <path fill={pearl.light} d="M3 2h3v1H3zm8 8h1v1h-1z" />
    </>
  ),
  integrations: (
    <>
      <path fill={outline} d="M3 1h10v2h1v2h1v3h-1v6h-1v1H3v-1H2V8H1V5h1V3h1z" />
      <path fill={oat.light} d="M3 8h10v6H3z" />
      <path fill={oat.shade} d="M3 8h10v1H3zm6 1h3v5H9z" />
      <path fill={sky.shade} d="M4 9h4v4H4z" />
      <path fill={sky.light} d="M4 9h4v3H4zm6 0h2v2h-2z" />
      <path fill={pearl.light} d="M5 9h1v1H5zm-1 1h1v1H4zm6 2h1v1h-1z" />
      <path fill={melon.shade} d="M4 2h8v2h1v1h1v2h-1v1h-2V7H9v1H7V7H5v1H3V7H2V5h1V4h1z" />
      <path fill={melon.base} d="M4 3h8v1h1v1h1v1H2V5h1V4h1z" />
      <path fill={melon.light} d="M4 2h8v1H4z" />
      <path fill={pearl.light} d="M6 3h1v4H5V5h1zm3 0h1v2h1v2H9z" />
    </>
  ),
}

const symbols = {
  boards: (
    <>
      <rect x="3" y="3.5" width="18" height="17" rx="3.5" />
      <path d="M8 8v5m4-5v8m4-8v3" />
    </>
  ),
  code: <path fill="none" d="m7 7-5 5 5 5m10-10 5 5-5 5m-3-13-4 16" />,
  integrations: (
    <>
      <path d="M4 11v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
      <path
        fill="none"
        d="M9.5 20v-5h5v5M2 9l2.5-5h15L22 9a3.33 3.33 0 0 1-6.67 0 3.33 3.33 0 0 1-6.66 0A3.33 3.33 0 0 1 2 9Z"
      />
    </>
  ),
}

export function GardenIcon({ name, pixel }: { name: keyof typeof illustrations; pixel: boolean }) {
  if (!pixel)
    return (
      <svg
        aria-hidden
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="currentColor"
        fillOpacity=".14"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {symbols[name]}
      </svg>
    )

  return (
    <svg
      aria-hidden
      width="24"
      height="24"
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className="pointer-events-none"
    >
      {illustrations[name]}
    </svg>
  )
}

export function Portrait({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className="shrink-0 rounded-full bg-avatar-lilac ring-2 ring-surface-sheet/80"
      shapeRendering="crispEdges"
      aria-hidden
    >
      <path fill={outline} d="M5 2h6v1h2v2h1v4h1v4h-3v2H4v-2H1V9h1V5h1V3h2z" />
      <path fill="#805864" d="M5 3h5v1H6v1H4v2H3V5h1V4h1zM2 10h1v2H2z" />
      <path fill="#ffcca4" d="M4 7h2V6h1V5h1v1h1v1h3v4h-1v1H9v2H7v-2H5v-1H4z" />
      <path fill={outline} d="M5 8h1v2H5zm5 0h1v2h-1z" />
      <path fill={melon.base} d="M4 10h2v1H4zm6 0h2v1h-2z" />
      <path fill={lavender.base} d="M4 14h2v-1h1v1h2v-1h1v1h2v2H4z" />
      <path fill={pearl.light} d="M12 3h1v3h-1zM11 4h3v1h-3z" />
      <path fill={butter.base} d="M12 4h1v1h-1z" />
    </svg>
  )
}
