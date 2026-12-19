import { useReducedMotion } from 'framer-motion'
import { memo } from 'react'

import { BotAvatarImage } from '../../components/agent/BotAvatarImage'
import { SproutSprite } from '../../components/secondary-sidebar/OfficeCharacters'
import { PixelOffice } from '../../components/secondary-sidebar/PixelOffice'

import { Typewriter } from './flow/Typewriter'

export function Heading({ title }: { title: string }) {
  const reduced = useReducedMotion()

  return (
    <h1 className="text-balance [overflow-wrap:anywhere] text-[27px] font-semibold leading-tight tracking-[-0.02em] text-main">
      <Typewriter key={title} text={title} tick={26} reduce={Boolean(reduced)} />
    </h1>
  )
}

// The sprout on the app icon, without its tile, so it can move independently.
export function Sprout() {
  return (
    <svg viewBox="0 0 24 30" shapeRendering="crispEdges" aria-hidden className="onb-sprout">
      <SproutSprite />
    </svg>
  )
}

export function ServerMark({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 20 20" shapeRendering="crispEdges" aria-hidden className={className}>
      <path fill="#354459" d="M2 2h16v1h1v14h-1v1H2v-1H1V3h1Z" />
      {[3, 11].map((y) => (
        <g key={y} transform={`translate(2 ${String(y)})`}>
          <path fill="#e2eff1" d="M0 0h16v6H0z" />
          <path fill="#9cb5c5" d="M0 5h16v1H0zM7 2h7v2H7z" />
          <path fill="#e16b40" d="M2 2h2v2H2z" />
        </g>
      ))}
    </svg>
  )
}

function Token({ lock }: { lock: boolean }) {
  return (
    <svg viewBox="0 0 28 26" aria-hidden shapeRendering="crispEdges" className="size-full">
      {lock ? (
        <>
          <path
            fill="#293445"
            d="M7 12V5h2V3h2V2h6v1h2v2h2v7h3v12H4V12zm4 0h6V6h-6z"
            fillRule="evenodd"
          />
          <path fill="#fff7db" d="M8 12V5h2V4h2V3h4v1h2v1h2v7h-2V6h-1V5h-6v1h-1v6z" />
          <path fill="#ffb65f" d="M5 13h18v10H5z" />
          <path fill="#ffe5a2" d="M5 13h18v2H5z" />
          <path fill="#dd7640" d="M5 21h18v2H5z" />
          <path fill="#293445" d="M12 16h4v3h-1v2h-2v-2h-1z" />
        </>
      ) : (
        <>
          <path fill="#64372a" d="M2 6h24v16H2z" />
          <path fill="#fff8df" d="M3 7h22v14H3z" />
          <path fill="#f2c89b" d="M3 19h2v-2h3v-2h3v-2h6v2h3v2h3v2h2v2H3z" />
          <path
            fill="#ba744d"
            d="M3 8h3v2h3v2h3v2h4v-2h3v-2h3V8h3v2h-3v2h-3v2h-3v2h-4v-2H9v-2H6v-2H3z"
          />
          <path fill="#ec6345" d="M11 13h2v1h2v-1h2v3h-1v1h-1v1h-2v-1h-1v-1h-1z" />
        </>
      )}
    </svg>
  )
}

export const Panorama = memo(function Panorama({
  scene,
}: {
  scene: 'start' | 'server' | 'code' | 'mfa' | 'invite' | 'ready'
}) {
  let parcel

  if (scene === 'server') parcel = <ServerMark className="size-full" />
  else if (scene !== 'start' && scene !== 'ready') parcel = <Token lock={scene === 'mfa'} />

  return (
    <div aria-hidden className="onb-panorama onb-scene px-corners overflow-hidden">
      {scene === 'ready' ? (
        <>
          <PixelOffice layout="lobby" />
          <div className="absolute bottom-[5%] left-1/2 flex w-[33%] -translate-x-1/2 items-end">
            {['01-vermeer-girl.svg', '07-ada.svg', '03-mona-lisa.svg'].map((file) => (
              <span key={file} className="onb-friend w-[27%]">
                <BotAvatarImage file={file} className="w-full object-contain" />
              </span>
            ))}
            <svg viewBox="0 0 24 32" className="w-[19%]" shapeRendering="crispEdges">
              <path fill="#392d32" d="M1 0h2v32H1zM3 2h8v1h8v-1h4v13h-5v1h-8v-1H3z" />
              <path fill="#ff885e" d="M3 3h7v1h10v-1h2v11h-5v1h-6v-1H3z" />
              <path fill="#fff9db" d="M7 8h2v2h2V8h2V6h2V5h2v3h-2v2h-2v2h-2v1H9v-2H7z" />
            </svg>
          </div>
        </>
      ) : (
        <PixelOffice parcel={parcel} />
      )}
    </div>
  )
})
