import { clsx } from 'clsx'

import { PixelLandscape } from './PixelLandscape'

/** A pixel monitor whose screen shows the Bot's landscape; asleep, the screen goes dark. */
export function PixelMonitor({ asleep = false }: { asleep?: boolean }) {
  return (
    <div aria-hidden="true" className="pixel-monitor flex w-full max-w-[220px] flex-col items-center">
      <div className="pixel-monitor-bezel px-corners w-full p-2">
        <div className={clsx('pixel-monitor-screen px-corners', asleep && 'is-asleep')}>
          <PixelLandscape />
        </div>
      </div>
      <div className="pixel-monitor-neck" />
      <div className="pixel-monitor-base px-corners" />
    </div>
  )
}
