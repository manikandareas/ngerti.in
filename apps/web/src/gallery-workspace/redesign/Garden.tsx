import { useId } from 'react'

import { avatarColors } from '../../../../../packages/pixel-avatar/palette'
import { bots } from '../sample'

import { Face } from './shared'

import type { GardenDesign } from '../options'
import type { ReactNode } from 'react'

import './garden.css'

const { matcha, seafoam, butter, rose, peach, pearl, iris, sky, mist, oat } = avatarColors
// The scene and controls share a two-pixel grid at the sidebar's native width.
const scenes = {
  a: { height: 54, horizon: 54, cat: 86 },
  b: { height: 52, horizon: 27, cat: 64 },
  c: { height: 63, horizon: 43, cat: 19 },
  d: { height: 66, horizon: 45, cat: 35 },
  e: { height: 53, horizon: 53, cat: 22 },
  f: { height: 67, horizon: 44, cat: 64 },
}

const day = {
  meadow: { sky: sky.light, mist: '#ade3d3', dark: '#69ae78', mid: '#a3d991', light: '#d5edb6' },
  dusk: { sky: '#ffcc99', mist: '#f8c7aa', dark: '#a58d61', mid: '#ced48d', light: '#ffe7aa' },
  bloom: { sky: '#f8d1e7', mist: '#ddd1ef', dark: '#b88da9', mid: '#efb2cc', light: '#ffdae2' },
}
const night = {
  meadow: { sky: iris.shade, mist: '#354a78', dark: '#245461', mid: '#317979', light: '#569692' },
  dusk: { sky: '#80559a', mist: '#564b78', dark: '#434770', mid: '#66618b', light: '#827a9c' },
  bloom: { sky: '#795696', mist: '#594974', dark: '#773e65', mid: '#ab5b81', light: '#c786a8' },
}

type Palette = Record<keyof typeof day.meadow, string>

type Props = { design: GardenDesign; dark: boolean }

export function Garden({ design, dark, children }: Props & { children: ReactNode }) {
  const { height, horizon, cat } = scenes[design]

  return (
    <footer
      data-garden={design}
      style={{ height: height * 2 }}
      className="garden relative isolate flex w-full shrink-0 items-end rounded-b-xl text-primary"
    >
      <Landscape design={design} dark={dark} />
      <div
        className="garden-mascot pointer-events-none absolute -z-10 -ml-[22px]"
        style={{ left: `${String(cat / 1.28)}%`, top: horizon * 2 - (design === 'c' ? 46 : 48) }}
        aria-hidden
      >
        <span className="absolute inset-x-1.5 bottom-0.5 -z-10 h-1 rounded-full bg-black/10" />
        <Face bot={bots[0]} size={44} />
        <svg
          viewBox="0 0 6 5"
          width="12"
          height="10"
          shapeRendering="crispEdges"
          className={design === 'e' ? 'absolute -right-3 top-2' : 'absolute -right-3 top-1'}
        >
          <path fill={peach.base} d="M0 0h2v1h2V0h2v3H5v1H4v1H2V4H1V3H0z" />
        </svg>
      </div>
      {design === 'c' && <Deck dark={dark} />}
      {children}
    </footer>
  )
}

function Landscape({ design, dark }: Props) {
  const id = useId()
  const { height, horizon } = scenes[design]
  const palette = dark ? night : day
  const colors = {
    a: palette.meadow,
    b: palette.meadow,
    c: palette.dusk,
    d: palette.bloom,
    e: palette.meadow,
    f: palette.meadow,
  }[design]
  const low = height === horizon
  const ground = low ? 11 : 17

  return (
    <svg
      aria-hidden
      viewBox={`0 0 128 ${String(height)}`}
      className="pointer-events-none absolute inset-0 -z-20 h-full w-full rounded-b-xl"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={colors.sky} stopOpacity="0" />
          <stop offset=".25" stopColor={colors.sky} stopOpacity=".09" />
          <stop offset="1" stopColor={colors.sky} stopOpacity={dark ? 0.63 : 0.55} />
        </linearGradient>
        <linearGradient id={`${id}-field`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={colors.light} />
          <stop offset=".45" stopColor={colors.light} stopOpacity={dark ? 0.24 : 0.5} />
          <stop offset="1" stopColor={colors.light} stopOpacity={dark ? 0.14 : 0.32} />
        </linearGradient>
      </defs>
      <rect width="128" height={horizon} fill={`url(#${id})`} />
      {design !== 'e' && <Sky design={design} dark={dark} />}
      <g transform={`translate(0 ${String(horizon - ground)}) scale(1 ${String(ground / 17)})`}>
        <Hills colors={colors} />
      </g>
      {!low && (
        <rect y={horizon} width="128" height={height - horizon} fill={`url(#${id}-field)`} />
      )}
      {design === 'e' && (
        <g transform="translate(0 3)">
          <Tree dark={dark} />
        </g>
      )}
      {design === 'd' && <Blossoms dark={dark} />}
    </svg>
  )
}

function Hills({ colors }: { colors: Palette }) {
  return (
    <>
      <path
        fill={colors.mist}
        d="M0 2h14V0h8v2h4v2h6v2h8v2h6v2h9v1h18V9h5V7h6V5h9V3h6V2h9v2h7V2h13v15H0z"
      />
      <path
        fill={colors.dark}
        d="M0 5h5V3h5v1h3v3h3V5h6v2h3v2h3v2h7v2h61v-3h4V8h6V6h6v2h4V5h3V3h6v2h3v12H0z"
      />
      <path
        fill={colors.mid}
        d="M0 8h6v2h5V9h6v2h5v-1h3v2h9v-2h6v2h7v2h35v-2h7v-2h6v2h8V9h4V8h7v3h4V9h10v8H0z"
      />
      <path fill={colors.light} d="M0 12h7v2h12v-1h9v2h9v-1h8v1h46v-1h9v-1h8v1h10v-2h10v5H0z" />
      <path
        fill={colors.dark}
        d="M8 15h3v1H8zm14-3h2v1h-2zm12 4h3v1h-3zm59-1h2v1h-2zm18-1h3v1h-3z"
      />
      {[5, 15, 28, 39, 89, 102, 116, 123].map((x, index) => (
        <g key={x} transform={`translate(${String(x)} ${String(11 + (index % 3))})`}>
          <path fill={colors.dark} d="M0 0h1v4H0zM1 2h2v1H1z" />
          <path
            fill={[pearl.light, butter.light, rose.light][index % 3]}
            d="M0-2h1v1h1v1H1v1H0V0h-1v-1h1z"
          />
        </g>
      ))}
    </>
  )
}

function Sky({ dark, design }: Props) {
  const { horizon } = scenes[design]
  const birds = design === 'c' ? 'translate(46 5)' : 'translate(8 1)'

  if (design === 'd') return null
  if (design === 'a')
    return (
      <g transform="translate(72 23)">
        {dark ? (
          <path
            fill={butter.light}
            d="M4 0h2v1H4v5h2v1h4V5h1v3H9v1H4V8H2V6H1V3h1V1h2zM18 3h1v3h-1zm-1 1h3v1h-3z"
          />
        ) : (
          <>
            <path fill={butter.light} d="M3 0h5v1h2v2h1v5h-1v2H8v1H3v-1H1V8H0V3h1V1h2z" />
            <path fill={pearl.light} d="M6 9h3V7h4V6h5v2h3v1h4v2H6z" />
          </>
        )}
      </g>
    )

  return (
    <g transform={`translate(0 ${String(horizon - 25)})`}>
      <g transform="translate(104 0)">
        {dark ? (
          <path fill={butter.light} d="M4 1h2v1H4v5h2v1h4V6h1v3H9v1H4V9H2V7H1V4h1V2h2z" />
        ) : (
          <>
            <path fill={butter.light} d="M3 0h5v1h2v2h1v5h-1v2H8v1H3v-1H1V8H0V3h1V1h2z" />
            <path fill={pearl.light} d="M-8 10h3V8h3V7h6v2h3v1h5v2H-8z" />
          </>
        )}
      </g>
      <g transform={birds}>
        {dark ? (
          <path
            fill={butter.light}
            d="M1 6h1v3H1zM0 7h3v1H0zM11 0h1v3h-1zM10 1h3v1h-3zM20 5h1v1h-1zM4 1h1v1H4z"
          />
        ) : (
          <>
            <path fill={pearl.light} d="M0 10h4V8h3V6h7v2h4v2h6v2H0z" />
            <path fill={mist.shade} d="M3 3h2v1h2V3h2v1H7v1H5V4H3zm9-3h2v1h1V0h2v1h-2v1h-1V1h-2z" />
          </>
        )}
      </g>
    </g>
  )
}

function Blossoms({ dark }: { dark: boolean }) {
  const trunk = dark ? '#563848' : '#a7656c'
  const edge = dark ? night.bloom.dark : '#e78bae'
  const light = dark ? night.bloom.light : '#ffc6de'

  return (
    <>
      {[0, 1].map((side) => (
        <g key={side} transform={side ? 'translate(128 2) scale(-1 1)' : 'translate(0 0)'}>
          <path fill={trunk} d="M0 19h4v8h3v-2h3v-3h3v4h-2v2H9v2H6v4H1V22H0z" />
          <path fill={edge} d="M0 8h10v2h4v3h6v3h4v7h-4v3h-5v-3h-5v-2H6v3H0z" />
          <path fill={light} d="M0 5h8v3h5v3h5v2h3v4h3v4h-2v2h-5v-3h-4v-3h-3v2H7v2H0z" />
          <path fill={pearl.light} d="M4 10h2v2H4zm11 4h2v2h-2zm3 13h2v1h-2zm8-7h2v1h-2z" />
        </g>
      ))}
      <path fill={edge} d="M54 24h2v1h-2zm19 3h1v2h-1zm15-4h2v1h-2zm-1 10h1v1h-1z" />
    </>
  )
}

function Deck({ dark }: { dark: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 128 24"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-12 w-full rounded-b-xl"
    >
      <path fill={dark ? '#432f35' : '#ffebc7'} d="M0 0h128v24H0z" />
      <path fill={dark ? '#754848' : oat.base} d="M0 0h128v2H0zM0 23h128v1H0z" />
      <path
        fill={dark ? '#996354' : oat.light}
        d="M0 0h128v1H0zM0 2h128v1H0zM3 5h5v1H3zm42 16h12v1H45zm41-16h8v1h-8zm28 15h8v1h-8z"
      />
      <path fill={dark ? '#432f35' : oat.shade} d="M24 0h1v2h-1zm38 0h1v2h-1zm42 0h1v2h-1z" />
    </svg>
  )
}

function Tree({ dark }: { dark: boolean }) {
  const leaves = dark ? seafoam : matcha

  return (
    <g opacity={dark ? 0.72 : 1}>
      <path fill={oat.shade} d="M11 21h5v11h3v-3h4v3h-2v2h-3v2h-2v6h2v2H8v-2h2V32H7v-3h4z" />
      <path fill={peach.light} d="M11 30h2v9h-2z" />
      <path fill={leaves.shade} d="M0 16h5v-5h6V8h11v4h5v5h4v5h3v6h-3v3H18v-2H9v2H0z" />
      <path fill={leaves.base} d="M0 15h4v-4h5V7h12v3h5v5h4v7h2v4h-4v2h-8v-4h-3v3H9v-2H6v3H0z" />
      <path fill={leaves.light} d="M0 15h4v-4h5V7h12v3h-5v2H9v4H5v3H0zm15 3h5v2h-5zm8-4h4v3h-4z" />
      <path fill={peach.shade} d="M7 19h3v3H7zm15 2h3v3h-3zM14 13h3v3h-3z" />
      <path fill={peach.light} d="M7 19h2v1H7zm15 2h2v1h-2zM14 13h2v1h-2z" />
    </g>
  )
}

export function Mark() {
  return (
    <svg
      width="27"
      height="27"
      className="shrink-0"
      viewBox="0 0 18 18"
      aria-hidden
      shapeRendering="crispEdges"
    >
      <path
        className="fill-status-success"
        d="M8 9h2v7H8zm2 3h2v-2h4v3h-2v1h-4zM8 15H5v-1H3v-3h3v1h2z"
      />
      <path className="fill-accent-primary" d="M7 1h4v2h3v4h-2v2h-2v1H8V9H6V7H4V3h3z" />
      <path className="fill-avatar-sand" d="M8 4h2v3H8z" />
    </svg>
  )
}
