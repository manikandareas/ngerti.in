// The last page of a review: what was read, what goes back to the Bot, and the way on.
import { ExternalLink, GitPullRequest, X } from 'lucide-react-native'
import { Linking, ScrollView, View } from 'react-native'

import { copy } from '../../copy'
import { BigButton, IconButton } from '../../kit/buttons'
import { T } from '../../kit/text'

import type { Comment } from './comments'

export function Done({
  height,
  width,
  files,
  branch,
  left,
  truncated,
  hasRemote,
  comments,
  url,
  onRemove,
  onShip,
  onSettle,
}: {
  height: number
  width: number
  files: number
  branch: string
  /** Parts not marked as read. */
  left: number
  truncated: boolean
  hasRemote: boolean
  comments: readonly Comment[]
  /** The pull request, once there is one. */
  url?: string
  onRemove: (comment: Comment) => void
  onShip: () => void
  onSettle: () => void
}) {
  const words = copy().review
  const { ship } = copy()
  const some = comments.length > 0
  const title = some
    ? words.comments(comments.length)
    : url
      ? ship.done
      : left
        ? words.someLeft(left)
        : words.allRead
  const note = some
    ? words.commentsNote
    : left && !url
      ? words.someLeftNote
      : words.allReadNote(files, branch)

  return (
    <ScrollView
      style={{ height, width }}
      bounces={false}
      nestedScrollEnabled
      contentContainerClassName="grow justify-center px-6 py-4"
    >
      <T
        accessibilityRole="header"
        className="text-[31px] font-semibold leading-[1.15] tracking-[-0.6px]"
      >
        {title}
      </T>
      <T className="mt-3 leading-relaxed text-secondary">{note}</T>
      {truncated && <T className="mt-3 leading-relaxed text-secondary">{words.truncated}</T>}
      {comments.map((comment) => (
        <View
          key={`${comment.path} ${String(comment.line)} ${comment.quote}`}
          className="mt-3 flex-row items-start rounded-[14px] bg-surface-sunken py-1 pl-4"
        >
          <View className="min-w-0 flex-1 py-2">
            <T numberOfLines={1} className="font-mono text-[13px] text-tertiary">
              {`${comment.path.slice(comment.path.lastIndexOf('/') + 1)}:${String(comment.line)}`}
            </T>
            <T className="mt-0.5">{comment.text}</T>
          </View>
          <IconButton
            icon={X}
            label={words.removeComment}
            tone="text-tertiary"
            onPress={() => onRemove(comment)}
          />
        </View>
      ))}
      <View className="mt-8 gap-2.5">
        {url && !some ? (
          <>
            <BigButton tone="accent" icon={ExternalLink} onPress={() => void Linking.openURL(url)}>
              {ship.open}
            </BigButton>
            <BigButton tone="quiet" onPress={onSettle}>
              {words.settle}
            </BigButton>
          </>
        ) : !some && !hasRemote ? (
          <T className="leading-relaxed text-secondary">{ship.need['no-remote']}</T>
        ) : (
          <BigButton tone="accent" icon={some ? undefined : GitPullRequest} onPress={onShip}>
            {some ? words.sendComments : words.ship}
          </BigButton>
        )}
      </View>
    </ScrollView>
  )
}
