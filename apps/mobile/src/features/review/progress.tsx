import { View } from 'react-native'

import { copy } from '../../copy'
import { T } from '../../kit/text'

import type { ReviewFile } from './use-review'

/** More files than this would leave slivers, so they share one bar. */
const MOST = 20

/** A segment for each file: the current file is highlighted, green is read. */
export function Progress({
  changes,
  current,
  read,
  label,
}: {
  changes: ReviewFile[]
  current: number
  /** For each file, whether every part of it was marked as read. */
  read: readonly boolean[]
  label: string
}) {
  const done = read.filter(Boolean).length
  const files = changes.length
  const added = changes.reduce((sum, file) => sum + file.added, 0)
  const removed = changes.reduce((sum, file) => sum + file.removed, 0)

  return (
    <>
      <View className="flex-row items-center gap-3 px-5 pt-2">
        <T className="flex-1 text-[16px] font-semibold">{copy().review.changed(files)}</T>
        <T className="font-mono text-[14px] text-status-success">+{added}</T>
        <T className="font-mono text-[14px] text-status-danger">−{removed}</T>
      </View>
      <View
        accessible
        accessibilityLabel={label}
        accessibilityLiveRegion="polite"
        className="flex-row gap-1.5 px-5 py-2"
      >
        {files > MOST ? (
          <View className="h-1 flex-1 overflow-hidden rounded-full bg-line-control">
            <View
              style={{ width: `${(100 * done) / files}%` }}
              className="h-1 rounded-full bg-status-success"
            />
          </View>
        ) : (
          Array.from({ length: files }, (_, i) => (
            <View
              key={i}
              className={`h-1 flex-1 rounded-full ${
                read[i]
                  ? 'bg-status-success'
                  : i === current
                    ? 'bg-action-primary'
                    : 'bg-line-control'
              }`}
            />
          ))
        )}
      </View>
    </>
  )
}
