import { useReducedMotion } from 'framer-motion'
import { useEffect } from 'react'

import { PixelOffice } from '../../components/secondary-sidebar/PixelOffice'
import { Button } from '../../components/ui/button'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { Sprout } from './Artwork'
import { Typewriter } from './flow/Typewriter'

import './splash.css'

export function Splash({ onContinue, auto }: { onContinue: () => void; auto: boolean }) {
  const reduce = useReducedMotion()
  const finish = useStableCallback(onContinue)

  useEffect(() => {
    // Free preview holds the last frame for inspection. A journey goes straight to login.
    if (!auto) return
    const timer = window.setTimeout(finish, reduce ? 0 : 2400)

    return () => window.clearTimeout(timer)
  }, [auto, finish, reduce])

  return (
    <div className="onb-splash office-wall titlebar-drag absolute inset-0 isolate overflow-hidden">
      <PixelOffice />
      <div className="onb-memos" aria-hidden>
        <svg viewBox="0 0 20 16" shapeRendering="crispEdges">
          <path fill="#b58169" d="M1 2h6v1h4v1h7v5h-1v4H9v-1H5v-1H1z" />
          <path fill="#fff3d6" d="M1 1h6v1h4v1h8v4h-1v4H9v-1H5V9H1z" />
          <path fill="#faac72" d="M3 3h3v1H3zM6 4h4v1H6zM10 5h5v1h-5z" />
          <path fill="#ac9eae" d="M3 6h3v1H3zM6 7h5v1H6z" />
        </svg>
        <svg viewBox="0 0 20 16" shapeRendering="crispEdges">
          <path fill="#ac7580" d="M4 5h12v9H4z" />
          <path fill="#ffb65e" d="M4 3h6V2h6v8h-2v2H9v1H4z" />
          <path fill="#fff0b6" d="M6 5h5v1H6zM6 8h8v1H6zM14 10h2v2h-2z" />
        </svg>
      </div>
      <div className="onb-signature">
        <Sprout />
        <h1 className="onb-lettering">
          <Typewriter text="Ngertiin" delay={300} tick={140} reduce={Boolean(reduce)} />
          <svg aria-hidden viewBox="0 0 60 5" shapeRendering="crispEdges" className="onb-swash">
            <path d="M0 4h4V3h7V2h11V1h22v1h9v1h5v1H48V3H25v1H11v1H0z" />
          </svg>
        </h1>
      </div>
      <Button
        variant="plain"
        onClick={onContinue}
        className="titlebar-no-drag absolute right-4 top-3 cursor-pointer rounded-md px-3 py-1.5 text-[13px] font-medium hover:bg-black/10"
      >
        {auto ? t('Skip intro') : t('Continue')}
      </Button>
    </div>
  )
}
