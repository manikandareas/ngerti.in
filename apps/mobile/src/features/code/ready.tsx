// The Task that waits to be read, with the first lines that changed.
import { View } from 'react-native'

import { copy } from '../../copy'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { useFilePatch, useReview } from '../review/use-review'

import type { Task } from './groups'

const LINES = 4
const inks = {
  add: 'text-status-success',
  del: 'text-status-danger',
  same: 'text-secondary',
} as const
const signs = { add: '+', del: '−', same: ' ' } as const

export function Ready({ task, onPress }: { task: Task; onPress: () => void }) {
  const words = copy().code
  const { status, files, revision } = useReview(task.id)
  const [file] = files.filter(({ binary }) => !binary)
  const { hunks } = useFilePatch(task.id, file?.path ?? '', revision, Boolean(file))
  const rows = hunks?.[0]?.lines ?? []
  // One line before the first change says where it is.
  const from = Math.max(0, rows.findIndex(({ kind }) => kind !== 'same') - 1)
  const lines = rows.slice(from, from + LINES)
  const added = files.reduce((sum, one) => sum + one.added, 0)
  const removed = files.reduce((sum, one) => sum + one.removed, 0)
  const note = {
    loading: words.states.ready,
    ready: files.length ? words.read(files.length) : words.noChange,
    offline: words.asleep,
    unsupported: words.noChange,
    failed: words.states.ready,
  }[status]

  return (
    <Press
      onPress={onPress}
      accessibilityLabel={[task.title, task.project, note].filter(Boolean).join(', ')}
      className="mx-4 mt-2 rounded-[20px] border border-line-control bg-surface-raised"
    >
      {lines.length > 0 && (
        <View className="rounded-t-[20px] bg-surface-sunken px-5 py-4">
          {lines.map(({ kind, line, text }) => (
            <T
              key={`${kind}${String(line)}`}
              numberOfLines={1}
              allowFontScaling={false}
              className={`font-mono text-[13px] leading-[23px] ${inks[kind]}`}
            >
              {`${signs[kind]} ${text}`}
            </T>
          ))}
        </View>
      )}
      <View className="gap-2 px-5 py-4">
        <T numberOfLines={3} className="text-[21px] font-semibold leading-snug">
          {task.title}
        </T>
        <View className="flex-row items-center justify-between gap-3">
          <T numberOfLines={1} className="shrink text-[15px] text-secondary">
            {note}
          </T>
          {added + removed > 0 && (
            <T className="font-mono text-[13px] tabular-nums text-status-success">
              {`+${String(added)} `}
              <T className="font-mono text-[13px] tabular-nums text-status-danger">
                {`−${String(removed)}`}
              </T>
            </T>
          )}
        </View>
      </View>
    </Press>
  )
}
