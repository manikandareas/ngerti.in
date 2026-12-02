import { t } from '../../i18n'
import { PixelIcon } from '../ui/PixelIcon'


/** Beside a post, shown while the pointer is over it (`group/post`), as in Slack. */
export function ReplyButton({ onReply }: { onReply: () => void }) {
  return (
    <button
      type="button"
      title={t('Reply')}
      aria-label={t('Reply')}
      onClick={onReply}
      className="inline-flex size-7 shrink-0 items-center justify-center self-center rounded-md text-tertiary opacity-0 transition-opacity hover:bg-state-hover hover:text-main focus-visible:opacity-100 group-hover/post:opacity-100"
    >
      <PixelIcon rows={['..#....', '.##....', '######.', '.##...#', '..#...#', '......#']} />
    </button>
  )
}
