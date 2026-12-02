import { t } from '../../../i18n'
import { PX_STOP } from '../../ui/chatGlyphs'
import { PixelIcon } from '../../ui/PixelIcon'


/** Closes a turn the user stopped, in the muted style of the fold header. */
export function StoppedTurnEnding({ calls }: { calls: number }) {
  return (
    <div className="tt tt-tape flex items-center justify-center gap-2 text-[12.5px] text-tertiary">
      <PixelIcon rows={PX_STOP} size={1.6} />
      {t('Stopped by you')}
      {calls > 0 && (
        <span className="text-tertiary">
          · {calls === 1 ? t('1 call') : t('{n} calls', { n: String(calls) })}
        </span>
      )}
    </div>
  )
}
