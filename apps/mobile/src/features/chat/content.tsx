// What is inside a bubble, part by part.
import { ListChecks } from 'lucide-react-native'
import { useMemo } from 'react'
import { View } from 'react-native'

import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { Markdown } from '../../kit/markdown'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import { blocksOf } from './blocks'
import { FileTile } from './file-tile'
import { isPicture, Picture } from './picture'

import type { Block } from './blocks'
import type { Post } from './types'

const LINE = 'text-[16px] leading-[23px]'
const QUIET = 'my-1 text-[15px] text-tertiary'

export function Content({
  post,
  sessionId,
  onSteps,
}: {
  post: Post
  sessionId: string
  onSteps: (post: Post) => void
}) {
  const { parts, state, role, draft } = post
  const { blocks, steps } = useMemo(() => blocksOf(parts), [parts])
  const words = copy().chat
  const live = state === 'streaming'

  return (
    <>
      {steps.length > 0 && (
        <Press
          still
          hitSlop={10}
          onPress={() => onSteps(post)}
          className="mb-2 min-h-11 flex-row items-center gap-2 self-stretch rounded-2xl bg-surface-sunken px-4"
        >
          <Icon of={ListChecks} size={16} className="text-tertiary" />
          <T className="text-[14px] font-medium text-secondary">{words.steps(steps.length)}</T>
        </Press>
      )}
      {blocks.map((block, i) => (
        <Piece
          key={i}
          block={block}
          sessionId={sessionId}
          // People write plain words; only a Bot writes Markdown.
          plain={role === 'user' && !post.sender?.face}
          live={live && i === blocks.length - 1}
        />
      ))}
      {draft?.files.map((file) =>
        isPicture(file) ? (
          <Picture
            key={file.uri}
            uri={file.uri}
            name={file.fileName}
            disabled={draft.state === 'failed'}
          />
        ) : (
          <T key={file.uri} numberOfLines={1} className="text-[15px] text-secondary">
            {file.fileName}
          </T>
        ),
      )}
    </>
  )
}

function Piece({
  block,
  sessionId,
  plain,
  live,
}: {
  block: Block
  sessionId: string
  plain: boolean
  live: boolean
}) {
  const words = copy().chat

  switch (block.type) {
    case 'text':
      return plain ? (
        <T className={LINE}>{block.text}</T>
      ) : (
        <Markdown size={16} live={live}>
          {block.text}
        </Markdown>
      )
    case 'file':
      return <FileTile file={block} sessionId={sessionId} />
    case 'steering':
      return (
        <View className="my-1.5 self-end rounded-[14px] bg-bubble-user px-3 py-1.5">
          <T className="text-[15px] leading-[21px]">{block.text}</T>
        </View>
      )
    case 'error': {
      if (block.reason === 'cancelled') return <T className={QUIET}>{words.stoppedHere}</T>

      return (
        <View className="my-1">
          <T className="text-[15px] leading-[21px] text-status-danger">
            {block.reason === 'timeout' ? words.tookTooLong : words.brokeOff}
          </T>
          {/* What the runtime itself says, such as when a usage limit ends. */}
          {block.message !== '' && (
            <T className="mt-0.5 text-[15px] leading-[21px] text-secondary">{block.message}</T>
          )}
        </View>
      )
    }
    default:
      return <T className={QUIET}>{words.unknown}</T>
  }
}
