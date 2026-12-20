// The scene uses a 160 × 44 grid. Keep sprite coordinates integral.
import { useContext, useId } from 'react'

import { ThemeContext } from '../../hooks/useTheme'

import { useIdleMotion } from './useIdleMotion'

export type Scene =
  | 'hello'
  | 'cloud'
  | 'computer'
  | 'key'
  | 'move'
  | 'team'
  | 'folder'
  | 'sleep'
  | 'done'
  | 'chat'
  | 'wait'
  | 'repair'

const ink = '#502e2a'
const cream = '#fff7df'
const coral = '#ff9570'
const openEyes = 'M6 15h2v3H6zM13 15h2v3h-2z'
const closedEyes = 'M5 16h3v1H5zM13 16h3v1h-3z'
const lookingUp = 'M7 14h2v3H7zM14 14h2v3h-2z'
const idleEyes = [
  openEyes,
  closedEyes,
  openEyes,
  lookingUp,
  closedEyes,
  openEyes,
  closedEyes,
  openEyes,
].join(';')

export function Bao({
  x,
  sleepy = false,
  friend = false,
  idle = false,
}: {
  x: number
  sleepy?: boolean
  friend?: boolean
  idle?: boolean
}) {
  return (
    <g transform={`translate(${String(x)} 11)`}>
      <path
        fill={ink}
        d="M9 0h3v1h2v2h-1v3h3v1h2v2h2v3h1v3h1v15h-3v-2h-3v2h-4v-2H9v2H5v-2H3v2H0V14h1v-3h1V9h2V7h3V6h4V4H9z"
      />
      <path fill="#82b863" d="M10 1h2v1h1v1h-2V2h-1zM12 4h1v2h-1z" />
      <path
        fill={friend ? '#599987' : '#d56a4c'}
        d="M7 7h9v1h2v2h1v2h1v3h1v12h-5v2h-3v-2H8v2H6v-2H1V14h1v-3h1v-1h2V8h2z"
      />
      <path
        fill={friend ? '#9ed9af' : coral}
        d="M7 7h7v1h2v1h1v2h1v3h1v12h-2v-1h-3v1h-1v1h-3v-1H9v-1H6v1H5v1H2v-1H1V14h1v-3h1v-1h2V8h2z"
      />
      <path fill={cream} d="M7 8h5v1H7zM5 9h2v1H5zM3 11h2v1H4v1H3zM2 14h1v2H2z" />
      <path fill={ink} d={sleepy ? closedEyes : openEyes}>
        {idle && !sleepy && (
          <animate
            attributeName="d"
            calcMode="discrete"
            values={idleEyes}
            keyTimes="0;0.16;0.174;0.45;0.57;0.584;0.86;0.874"
            dur="10s"
            repeatCount="indefinite"
          />
        )}
      </path>
      <path fill="#ec6c65" d="M4 18h3v1H4zm10 0h3v1h-3z" />
      <path fill={ink} d="M9 18h1v1h1v-1h1v1h-1v1h-1v-1H9z" />
    </g>
  )
}

function Terminal({ x, sleep }: { x: number; sleep: boolean }) {
  return (
    <g transform={`translate(${String(x)} 17)`}>
      <path fill={ink} d="M3 0h25v1h2v18h-2v2h-9v1h4v2H6v-2h4v-1H2v-1H0V2h2V1h1z" />
      <path fill="#c69a78" d="M2 2h27v17h-2v1H2zM11 21h7v2h-7z" />
      <path fill={cream} d="M2 1h23v1h2v16H1V2h1z" />
      <path fill="#3b3848" d="M3 3h22v13H3z" />
      <path fill="#555567" d="M4 4h10v1h-1v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v1H5v1H4z" />
      <path
        fill={sleep ? '#fed68a' : '#96edb9'}
        d={
          sleep
            ? 'M12 7h5v1h-1v1h-1v1h-1v1h3v1h-5v-1h1v-1h1V9h1V8h-3z'
            : 'M7 7h2v1h1v1h1v2h-1v1H9v1H7v-2h1V9H7zM13 11h6v2h-6z'
        }
      />
      <path fill={ink} d="M22 17h2v1h-2zM28 4h1v5h-1z" />
    </g>
  )
}

function Parcel({ scene }: { scene: Scene }) {
  if (scene === 'folder' || scene === 'move')
    return (
      <g transform="translate(87 19)">
        <path fill={ink} d="M0 1h11v2h13v4h3v5h-1v4h-1v5H1v-2H0z" />
        <path fill="#df9763" d="M1 2h9v2h13v4H3v9H1z" />
        <path fill={ink} d="M5 0h15v9H5z" />
        <path fill={cream} d="M6 1h13v8H6z" />
        <path fill="#ffd17f" d="M4 8h22v3h-1v4h-1v4H2v-3h1v-4h1z" />
        <path fill={ink} d="M8 3h9v1H8zM8 5h5v1H8zM13 11h2v1h1v1h1v1h-1v1h-1v1h-2v-2h-3v-1h3z" />
      </g>
    )
  if (scene === 'key')
    return (
      <g transform="translate(85 15)">
        <path
          fill={ink}
          d="M18 0h8v2h2v2h2v10h-2v2h-2v2H16v2h-3v3H9v3H0v-7h2v-2h3v-2h2v-2h3v-2h2V5h2V2h4z"
        />
        <path
          fill="#ffca62"
          d="M18 2h7v1h2v2h1v8h-2v2h-2v1h-9v2h-4v3H7v3H2v-4h2v-2h2v-2h2v-2h3v-2h3V5h2V3h2z"
        />
        <path fill="#fff6c5" d="M16 5h2V3h6v1h-5v2h-2v3h-1zM4 20h2v-2h2v-2h2v2H8v2H6v2H4z" />
        <path fill={ink} d="M20 5h5v5h-5z" />
      </g>
    )
  if (scene === 'team') return <Bao x={89} friend />
  if (scene === 'cloud' || scene === 'wait')
    return (
      <g transform="translate(87 9)">
        <path fill={ink} d="M3 15h24v16H3z" />
        <path fill="#d7cfbb" d="M5 17h20v5H5zM5 24h20v5H5z" />
        <path fill={cream} d="M5 17h18v4H5zM5 24h18v4H5z" />
        <path fill={ink} d="M7 19h8v1H7zM7 26h8v1H7z" />
        <path fill="#62976b" d="M20 18h2v2h-2zm0 7h2v2h-2z" />
        <path fill="#534453" d="M0 6h3V4h4V2h2V0h10v2h3v3h5v2h2v6h-2v2H1v-2h-2V8h1z" />
        <path fill="#abc2e2" d="M1 7h3V5h4V3h2V1h8v2h3v3h5v2h2v4h-2v2H2v-2H0V9h1z" />
        <path fill="white" d="M1 7h3V5h4V3h2V1h8v2h2v3h3v2h2v3H1z" />
      </g>
    )
  if (scene === 'repair')
    return (
      <g transform="translate(86 18)">
        <path fill={ink} d="M1 5h8V0h11v5h9v17H0V5z" />
        <path fill={cream} d="M11 2h7v3h-7zM2 7h25v13H2z" />
        <path fill={coral} d="M2 7h25v3H2zM2 17h25v3H2z" />
        <path fill={ink} d="M13 9h3v3h3v3h-3v3h-3v-3h-3v-3h3z" />
      </g>
    )

  return <Terminal x={84} sleep={scene === 'sleep'} />
}

function Tree({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${String(x)} ${String(y)})`}>
      <path fill="#675343" d="M5 12h2v7H5z" />
      <path fill="#3f7661" d="M5 0h2v3h1v2h2v3H9v2h2v2h1v3H0v-3h1v-2h2V8H2V5h2V3h1z" />
      <path fill="#92bd7f" d="M5 0h1v6H4v1H2V5h2V3h1zM3 9h3v3H4v1H1v-2h1z" />
    </g>
  )
}

function Mood({ scene }: { scene: Scene }) {
  const loved = scene === 'hello' || scene === 'chat' || scene === 'team'

  if (loved)
    return (
      <path fill="#ef6758" d="M5 4h3v1h2V4h3v1h1v2h-1v1h-1v1h-1v1h-1v1H8v-1H7V9H6V8H5V7H4V5h1z" />
    )
  if (scene === 'repair') return <path fill="#dc5846" d="M8 2h2v5H8zM8 8h2v2H8z" />
  if (scene === 'wait') return <path fill={ink} d="M4 6h2v2H4zM8 6h2v2H8zM12 6h2v2h-2z" />

  return (
    <path
      fill="#368466"
      d="M4 6h2v1h1v1h1V7h1V6h1V5h1V4h1V3h2v2h-1v1h-1v1h-1v1h-1v1H9v1H7V9H6V8H4z"
    />
  )
}

const dusk = {
  sky: '#202338',
  haze: '#434064',
  sun: '#fff3b6',
  cloud: '#575878',
  mountains: '#4a5772',
  hills: '#334757',
  grass: '#2b4140',
  path: '#485b48',
  blades: '#86a57b',
}
const day = {
  sky: '#d8ebf9',
  haze: '#fff2d9',
  sun: '#ffda85',
  cloud: '#ffffff',
  mountains: '#b8d6d5',
  hills: '#8cbaa0',
  grass: '#add087',
  path: '#d5e69e',
  blades: '#679f61',
}

export function Scenery({ scene, dark }: { scene: Scene; dark?: boolean }) {
  const theme = useContext(ThemeContext)
  const skyId = useId()
  const idle = useIdleMotion()
  const night = dark ?? theme?.resolved === 'dark'
  const palette = night ? dusk : day
  const { sky, haze } = palette

  const alone = ['hello', 'done', 'chat'].includes(scene)
  const asleep = scene === 'sleep'

  return (
    <svg
      aria-hidden="true"
      className="block w-full"
      viewBox="0 0 160 44"
      shapeRendering="crispEdges"
    >
      <defs>
        <linearGradient id={skyId} x2="0" y2="1">
          <stop stopColor={sky} />
          <stop offset="1" stopColor={haze} />
        </linearGradient>
      </defs>
      {/* Extend the horizon when a short dialog limits the height of the scene. */}
      <path fill={`url(#${skyId})`} d="M-160 0h480v44h-480z" />
      <path fill={palette.mountains} d="M-160 23H0v21h-160zM160 22h160v22H160z" />
      <path fill={palette.hills} d="M-160 24H0v20h-160zM160 23h160v21H160z" />
      <path fill={palette.grass} d="M-160 34H0v10h-160zM160 31h160v13H160z" />
      <path fill={palette.path} d="M-160 39H0v5h-160zM160 39h160v5H160z" />
      <Tree x={-12} y={16} />
      <Tree x={171} y={20} />
      <g fill={palette.sun}>
        <path d="M121 6h8v1h2v2h1v7h-1v2h-2v1h-8v-1h-2v-2h-1V9h1V7h2z" />
        {night && <path fill={sky} d="M125 5h7v2h2v9h-6v-1h-2v-2h-2V7h1z" />}
      </g>
      <g fill={palette.cloud}>
        <path d="M0 16h8v-2h5v-3h3V9h9v2h3v4h6v2h6v2H0zM31 23h6v-2h5v-2h9v2h5v2h4v1H31zM113 21h6v-2h8v-3h4v-3h7v2h4v3h7v2h11v3h-47z" />
      </g>
      <path
        fill={palette.mountains}
        d="M0 23h6v-2h8v3h6v2h5v3h13v-2h6v-2h5v-2h3v-2h4v3h4v3h6v3h43v-3h6v-2h9v3h10v-2h7v-3h6v-2h7v-2h6v24H0z"
      />
      <path
        fill={palette.hills}
        d="M0 24h6v2h9v2h8v2h9v-1h6v2h12v2h65v-2h10v-2h9v-1h7v-3h10v-2h9v21H0z"
      />
      <path fill={palette.grass} d="M0 34h15v-2h22v3h17v-1h56v2h18v-3h17v-2h15v13H0z" />
      <path fill={palette.path} d="M0 39h28v-2h17v-2h70v2h17v2h28v5H0z" />
      <Tree x={13} y={19} />
      <Tree x={23} y={22} />
      <Tree x={131} y={20} />
      <Tree x={142} y={16} />
      <path
        fill={palette.blades}
        d="M2 38h4v1H2zM33 40h4v1h-4zM41 36h2v1h-2zM46 42h4v1h-4zM118 39h4v1h-4zM128 41h6v1h-6zM147 38h3v1h-3zM154 42h4v1h-4z"
      />
      <path fill={coral} d="M8 37h2v2H8zM36 36h2v2h-2zM126 37h2v2h-2zM149 40h2v2h-2z" />
      <path fill={cream} d="M11 39h2v2h-2zM39 35h2v2h-2zM120 41h2v2h-2zM154 37h2v2h-2z" />
      <g fill="white">
        <path d="M40 5h1v2h2v1h-2v2h-1V8h-2V7h2zM106 4h1v2h2v1h-2v2h-1V7h-2V6h2zM51 13h2v2h-2zM137 6h1v1h-1zM114 23h2v2h-2zM28 5h1v1h-1z" />
      </g>
      <path
        fill={ink}
        opacity=".24"
        d={alone ? 'M65 39h30v2H65z' : 'M48 39h33v2H48zm34 0h34v2H82z'}
      />
      <Bao x={alone ? 69 : 54} sleepy={asleep} idle={idle} />
      {!alone && <Parcel scene={scene} />}
      {asleep ? (
        <path
          fill={night ? cream : ink}
          d="M77 11h5v1h-1v1h-1v1h-1v1h3v1h-5v-1h1v-1h1v-1h1v-1h-3zM85 4h5v2h-1v1h-1v1h2v1h-5V8h1V7h1V6h1V5h-3z"
        />
      ) : (
        <g transform={alone ? 'translate(91 5)' : 'translate(76 3)'}>
          <path fill={ink} d="M2 0h14v1h2v11h-2v1H7v2H5v1H3v-3H1v-1H0V2h2z" />
          <path fill={cream} d="M2 1h14v1h1v9h-1v1H6v2H4v-2H2v-1H1V2h1z" />
          <Mood scene={scene} />
        </g>
      )}
    </svg>
  )
}
