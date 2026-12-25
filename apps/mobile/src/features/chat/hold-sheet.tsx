// What can be done with one message that is held.
import { setStringAsync } from 'expo-clipboard'
import { Copy, CornerUpLeft, RotateCcw, Share2, Trash2 } from 'lucide-react-native'
import { useRef, useState } from 'react'
import { Share } from 'react-native'

import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

import { textOf } from './blocks'
import { plain } from './plain'

import type { Post } from './types'
import type { LucideIcon } from '../../kit/icon'

export function HoldSheet({
  post,
  onReply,
  onRetry,
  onDiscard,
  onClose,
}: {
  post?: Post
  onReply?: (post: Post) => void
  onRetry: (id: string) => void
  onDiscard: (id: string) => void
  onClose: () => void
}) {
  // The sheet slides away with the words it was opened with.
  const [shown, setShown] = useState(post)
  const next = useRef<(() => void) | undefined>(undefined)

  if (post && post !== shown) setShown(post)
  if (!shown) return null
  const words = copy().chat
  const text = textOf(shown.parts)
  const then = (run: () => void) => () => {
    next.current = run
    onClose()
  }
  const line = (icon: LucideIcon, title: string, run: () => void, danger = false) => (
    <Row
      lead={<Icon of={icon} className={danger ? 'text-status-danger' : 'text-secondary'} />}
      title={danger ? <T className="text-status-danger">{title}</T> : title}
      label={title}
      end={null}
      onPress={then(run)}
    />
  )

  return (
    <BottomSheet
      open={post !== undefined}
      title={shown.sender?.name ?? words.you}
      onClose={onClose}
      onGone={() => {
        next.current?.()
        next.current = undefined
      }}
    >
      {text !== '' && (
        <T numberOfLines={3} className="px-6 pb-3 text-[15px] leading-snug text-secondary">
          {plain(text)}
        </T>
      )}
      {shown.draft ? (
        <>
          {line(RotateCcw, words.retry, () => onRetry(shown.id))}
          {line(Trash2, words.discard, () => onDiscard(shown.id), true)}
        </>
      ) : (
        <>
          {onReply && line(CornerUpLeft, words.reply, () => onReply(shown))}
          {text !== '' &&
            line(Copy, words.copy, () => {
              void setStringAsync(text)
              snack.show({ text: words.copied })
            })}
          {text !== '' && line(Share2, words.share, () => void Share.share({ message: text }))}
        </>
      )}
    </BottomSheet>
  )
}
