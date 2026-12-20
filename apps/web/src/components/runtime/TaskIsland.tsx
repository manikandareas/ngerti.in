import { useContext, useState } from 'react'

import { ThemeContext } from '../../hooks/useTheme'
import { t } from '../../i18n'

import { Bao } from './Scenery'
import { useIdleMotion } from './useIdleMotion'

const seasons = [
  {
    name: t('Summer|season'),
    leaf: '#75bc72',
    light: '#bce67b',
    shade: '#37906d',
    grass: '#93ce73',
    fruit: '#ff8b62',
  },
  {
    name: t('Autumn|season'),
    leaf: '#ed9049',
    light: '#ffd36b',
    shade: '#bd5951',
    grass: '#dfb957',
    fruit: '#ffe596',
  },
  {
    name: t('Winter|season'),
    leaf: '#9dcce7',
    light: '#fffdf6',
    shade: '#678fb2',
    grass: '#bddfeb',
    fruit: '#ff7566',
  },
  {
    name: t('Spring|season'),
    leaf: '#f79aba',
    light: '#ffcfce',
    shade: '#cb698c',
    grass: '#a9ce77',
    fruit: '#fff7da',
  },
]

type Palette = (typeof seasons)[number]

function Drift({ offset, duration }: { offset: string; duration: string }) {
  return (
    <animateTransform
      attributeName="transform"
      type="translate"
      values={`0 0;${offset};0 0`}
      calcMode="spline"
      keyTimes="0;0.5;1"
      keySplines=".42 0 .58 1;.42 0 .58 1"
      dur={duration}
      repeatCount="indefinite"
    />
  )
}

function Orchard({ colors }: { colors: Palette }) {
  return (
    <g transform="translate(50 6)">
      <path fill="#673f3c" d="M12 16h6v13h3v-4h4v6h-3v2h-4v5h2v2H9v-2h3v-5H9v-2H6v-5h3v3h3z" />
      <path fill="#b76d47" d="M13 25h2v14h-4v-1h2zM16 30h6v-3h1v4h-7z" />
      <path
        fill="#493c3b"
        d="M10 0h11v2h4v3h3v5h2v4h2v8h-2v3h-4v2h-7v2h-8v-2H5v-2H1v-4h-2v-9h2V9h3V5h3V2h3z"
      />
      <path
        fill={colors.shade}
        d="M10 1h11v2h3v3h3v5h2v4h2v6h-2v3h-4v2h-7v2h-6v-2H5v-2H2v-4H0v-7h2v-3h3V6h3V3h2z"
      />
      <path
        fill={colors.leaf}
        d="M10 1h10v2h4v3h2v5h2v4h-3v3h-6v3h-6v-2H9v3H4v-2H0v-7h2v-3h3V6h3V3h2zM23 22h3v2h-3zM12 24h4v1h-4z"
      />
      <path
        fill={colors.light}
        d="M10 1h9v2h3v2h-7v2h-5v3H7v3H3v3H0v-3h2v-3h3V6h3V3h2zM12 12h3v2h-3zM18 7h3v2h-3zM7 15h2v1H7z"
      />
      <path
        fill={colors.fruit}
        d="M6 11h3v3H6zM16 16h3v3h-3zM21 8h3v3h-3zM26 17h2v2h-2zM4 19h2v2H4z"
      />
      <path fill="#fff6de" d="M6 11h1v1H6zM16 16h1v1h-1zM21 8h1v1h-1z" />
    </g>
  )
}

function Island({ colors, idle }: { colors: Palette; idle: boolean }) {
  return (
    <>
      <path
        fill="#684538"
        d="M49 44h4v-3h7v-2h14v-2h44v2h12v2h7v2h6v6h-4v4h-8v3h-6v4h-5v2h-8v-2h-6v4h-4v3H91v-2h-6v-3h-8v-2h-8v-4h-6v-2h-7v-3h-7z"
      />
      <path
        fill="#9d5d46"
        d="M51 48h88v3h-10v3h-5v4h-6v2h-5v-2h-11v5h-3v2h-7v-2h-5v-3H77v-3H67v-4h-8v-2h-8z"
      />
      <path fill="#d4925a" d="M55 46h78v5h-13v4h-9v-2h-8v4h-6v4h-5v-3h-7v-3H74v-2h-9v-3H55z" />
      <path fill="#f2b66c" d="M73 51h5v2h-5zM84 53h3v3h-3zM100 52h5v2h-5zM115 53h3v1h-3z" />
      <path
        fill="#425f4b"
        d="M47 44h5v-3h6v-2h13v-2h47v1h14v2h5v2h6v2h2v4h-5v2h-12v3h-5v-2h-13v2h-7v-2H94v2h-8v-2H70v2h-6v-2h-7v-2H47z"
      />
      <path
        fill={colors.grass}
        d="M48 45h5v-3h6v-2h13v-2h45v1h14v2h5v2h6v2h2v2h-6v2h-12v2h-2v-2h-15v2h-5v-2H92v2h-5v-2H68v2h-3v-2h-7v-2H48z"
      />
      <path
        fill={colors.light}
        d="M54 42h5v-2h14v-2h30v3H78v2H64v2H54zM87 44h18v-3h19v2h-12v2h-9v2H87zM130 43h6v2h-6zM72 46h4v1h-4z"
      />
      <path
        fill="#344c46"
        opacity=".4"
        d="M59 43h14v2H59zM82 44h28v3H82zM114 43h15v2h-15zM54 46h4v1h-4zM134 46h4v1h-4z"
      />
      <path
        fill="#4b925e"
        d="M48 44v-4h2v2h2v-5h2v5h3v2zM71 44v-4h2v2h2v-6h1v5h2v-2h2v5zM127 43v-5h3v3h1v-6h2v5h3v-2h2v5zM73 49h2v5h-2zM76 49h2v9h-2zM128 49h2v6h-2z"
      />
      <path fill="#ffcb52" d="M51 36h4v4h-4zM73 34h5v4h-5zM130 34h4v4h-4zM136 37h3v3h-3z" />
      <path
        fill="#fffaf0"
        d="M52 35h2v2h-2zM74 33h3v3h-3zM131 33h2v2h-2zM59 40h2v2h-2zM79 44h2v2h-2zM132 44h2v2h-2z"
      />
      <path
        fill="#65b8d8"
        d="M107 48h10v9h-2v8h-2v-4h-2v6h-2v-8h-2zM109 69h2v2h-2zM117 60h1v3h-1z"
      />
      <path fill="#b4edfa" d="M105 47h12v2h-5v8h-2v-7h-4zM114 52h2v6h-2zM113 67h1v2h-1z" />
      {idle && (
        <path fill="#efffff" d="M109 50h1v3h-1zM114 53h1v2h-1z">
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 0;0 12"
            dur="1.4s"
            repeatCount="indefinite"
          />
          <animate attributeName="opacity" values="0;1;1;0" dur="1.4s" repeatCount="indefinite" />
        </path>
      )}
    </>
  )
}

const rise =
  'motion-safe:transition-transform motion-safe:duration-[var(--duration-fast)] motion-safe:ease-[var(--ease-smooth-out)]'

function Postbox({ ready }: { ready: boolean }) {
  return (
    <g transform="translate(110 20)">
      <path fill="#573535" d="M7 12h5v12H7zM3 0h14v1h2v2h2v12H0V3h1V1h2z" />
      <path fill="#db8b59" d="M8 15h2v8H8z" />
      <path fill="#c94e48" d="M4 1h13v1h1v2h2v10H1V4h1V2h2z" />
      <path fill="#ff8567" d="M5 1h11v1h2v2h1v7H8V4H6z" />
      <path fill="#ffa881" d="M4 1h11v2H7v2H1V4h1V2h2z" />
      <path fill="#573535" d="M6 1h2v2h1v11H8V4H7V2H6zM2 6h5v2H2z" />
      <path fill="#ff7956" d="M2 10h5v3H2z" />
      {ready && <path fill="#563634" d="M13 0h2v9h-2z" />}
      <g className={rise + (ready ? ' -translate-y-[9px]' : '')}>
        <path fill="#563634" d="M13 3h9v6h-9z" />
        <path fill="#ffdb75" d="M14 4h7v4h-7z" />
      </g>
      <path fill="#573535" d="M12 8h4v4h-4z" />
      <path fill="#ffe5af" d="M13 9h2v2h-2z" />
    </g>
  )
}

function Sky({ night, idle }: { night: boolean; idle: boolean }) {
  return (
    <>
      <path
        fill={night ? '#ffecab' : '#ffd16e'}
        d={
          night
            ? 'M32 5h6v2h-3v7h2v2h3v1h5v2h-2v2h-4v1h-7v-2h-3v-3h-2v-7h2V7h3z'
            : 'M32 5h8v2h3v3h2v8h-2v3h-3v2h-8v-2h-3v-3h-2v-8h2V7h3z'
        }
      />
      <g>
        {idle && <Drift offset="5 0" duration="13s" />}
        <path
          fill={night ? '#555d86' : '#cce9fc'}
          d="M3 23h5v-3h5v-4h3v-2h9v2h3v4h7v2h6v3H3zM27 31h6v-2h6v-3h9v3h7v4H27zM135 37h5v-3h5v-5h4v-2h9v2h3v4h7v3h8v3h-41zM150 46h8v-2h9v-3h7v3h9v3h-33z"
        />
        <path
          fill={night ? '#777f9b' : '#e4f4ff'}
          d="M8 21h7v-4h10v2h3v3h6v1H8zM141 35h6v-4h4v-2h6v3h4v3h6v2h-26zM8 28h9v1H8zM175 37h8v1h-8z"
        />
      </g>
      <path
        fill={night ? '#fff0b4' : '#ffad50'}
        d="M14 6h2v2h2v2h-2v2h-2v-2h-2V8h2zM36 41h2v2h2v2h-2v2h-2v-2h-2v-2h2zM150 52h1v2h2v1h-2v2h-1v-2h-2v-1h2zM93 4h2v2h-2zM43 57h2v2h-2zM174 22h2v2h-2z"
      />
      <g shapeRendering="geometricPrecision">
        {idle && <Drift offset="2 2" duration="3.8s" />}
        <path
          d="M108 15C113 5 128 2 136 12S122 20 132 10Q141 1 157 11"
          fill="none"
          stroke={night ? '#90aec3' : '#75a5bc'}
          strokeDasharray="2.5 2"
          strokeWidth="1"
        />
        <g
          className={`${rise} motion-safe:group-hover:translate-x-1 motion-safe:group-hover:-translate-y-0.5`}
        >
          <path fill="#fffaf0" stroke="#527391" strokeLinejoin="round" d="M151 9l21-6-6 16-7-6z" />
          <path
            fill="#96cdee"
            stroke="#527391"
            strokeLinejoin="round"
            d="M157 12l15-9-12 11-3 4z"
          />
        </g>
      </g>
    </>
  )
}

export function TaskIsland({
  ready,
  dark,
  season,
  onSeasonChange,
}: {
  ready: boolean
  dark?: boolean
  season?: number
  onSeasonChange?: (season: number) => void
}) {
  const theme = useContext(ThemeContext)
  const night = dark ?? theme?.resolved === 'dark'
  const [localSeason, setSeason] = useState(0)
  const current = season ?? localSeason
  const colors = seasons[current]
  const idle = useIdleMotion()

  return (
    <button
      type="button"
      aria-label={t('Change the season on Bao’s island. Current season: {season}', {
        season: colors.name,
      })}
      title={t('Change the season on Bao’s island')}
      onClick={() => (onSeasonChange ?? setSeason)((current + 1) % seasons.length)}
      className="group mx-auto block w-full max-w-[384px] rounded-2xl focus-visible:ring-2 focus-visible:ring-line-focus"
    >
      <svg
        aria-hidden="true"
        className="block w-full"
        viewBox="0 0 192 72"
        shapeRendering="crispEdges"
      >
        <Sky night={night} idle={idle} />
        <g>
          {idle && <Drift offset="0 -2" duration="5.6s" />}
          <Orchard colors={colors} />
          <Island colors={colors} idle={idle} />
          <Postbox ready={ready} />
          <g className={`${rise} motion-safe:group-hover:-translate-y-0.5`}>
            <g transform="translate(0 5)">
              <Bao x={85} idle={idle} />
            </g>
            {ready && (
              <g>
                <path fill="#fc695e" d="M96 6h4v2h2V6h4v1h1v4h-2v2h-2v2h-3v-2h-2v-2h-2V9h-1V7h1z" />
                <path fill="#693935" d="M89 36h14v9H89z" />
                <path fill="#fff5d8" d="M90 37h12v7H90z" />
                <path fill="#e79864" d="M90 37h2v1h2v1h4v-1h2v-1h2v1h-2v1h-2v1h-4v-1h-2v-1h-2z" />
                <path fill="#f96550" d="M95 39h2v2h-2z" />
              </g>
            )}
          </g>
        </g>
      </svg>
    </button>
  )
}
