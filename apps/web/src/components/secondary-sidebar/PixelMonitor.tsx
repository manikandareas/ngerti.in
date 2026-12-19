import { clsx } from 'clsx'

import { PixelOffice } from './PixelOffice'

/** A pixel monitor whose screen shows the Bot's office; asleep, the screen goes dark. */
export function PixelMonitor({ asleep = false }: { asleep?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="pixel-monitor flex w-full max-w-[220px] flex-col items-center"
    >
      <div className="pixel-monitor-bezel px-corners w-full p-2">
        <div className={clsx('pixel-monitor-screen px-corners', asleep && 'is-asleep')}>
          <PixelOffice layout="monitor" />
        </div>
      </div>
      <div className="pixel-monitor-neck" />
      <div className="pixel-monitor-base px-corners" />
    </div>
  )
}
