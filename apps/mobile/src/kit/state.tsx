// What a list shows when it has nothing to show.
import { useEffect, useState } from 'react'
import { View } from 'react-native'

import { copy } from '../copy'

import { BigButton } from './buttons'
import { T } from './text'

import type { ReactNode } from 'react'

const PATIENCE_MS = 250

/** Rows to come. Quick answers never show them, so a fast screen does not flash. */
export function LoadingRows({ rows = 3 }: { rows?: number }) {
  const [late, setLate] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setLate(true), PATIENCE_MS)

    return () => clearTimeout(timer)
  }, [])
  if (!late) return null

  return (
    <View accessible accessibilityLabel={copy().common.loading} className="opacity-40">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} className="min-h-[60px] flex-row items-center gap-3.5 px-5 py-2.5">
          <View className="size-12 rounded-full bg-surface-sunken" />
          <View className="flex-1 gap-2">
            <View className="h-4 w-3/5 rounded-md bg-surface-sunken" />
            <View className="h-3.5 w-4/5 rounded-md bg-surface-sunken" />
          </View>
        </View>
      ))}
    </View>
  )
}

/** One sentence and one way on. */
export function Empty({
  art,
  children,
  action,
  onAction,
}: {
  art?: ReactNode
  children: string
  action?: string
  onAction?: () => void
}) {
  return (
    <View className="items-center gap-5 px-10 py-12">
      {art}
      <T className="text-center leading-relaxed text-secondary">{children}</T>
      {action && (
        <BigButton tone="quiet" onPress={onAction} className="px-7">
          {action}
        </BigButton>
      )}
    </View>
  )
}

export const Failed = ({ onRetry }: { onRetry: () => void }) => (
  <Empty action={copy().common.retry} onAction={onRetry}>
    {copy().common.failed}
  </Empty>
)
