import { ChevronRight } from 'lucide-react-native'
import { useContext } from 'react'
import { View } from 'react-native'

import { Icon } from './icon'
import { Press } from './press'
import { RowActions } from './row-actions'
import { T } from './text'

import type { LucideIcon } from './icon'
import type { ReactNode } from 'react'

export function Row({
  lead,
  title,
  note,
  end,
  noteClass = 'text-tertiary',
  lines = 2,
  onPress,
  onLongPress,
  label,
}: {
  lead?: ReactNode
  title: ReactNode
  note?: ReactNode
  /** `null` leaves the end empty; leaving it out shows the chevron of a row that opens. */
  end?: ReactNode
  noteClass?: string
  lines?: number
  onPress?: () => void
  onLongPress?: () => void
  label?: string
}) {
  const swipe = useContext(RowActions)
  const inside = (
    <>
      {lead}
      <View className="min-w-0 flex-1">
        <T numberOfLines={lines} className="leading-snug">
          {title}
        </T>
        {note !== undefined && note !== '' && (
          <T numberOfLines={lines} className={`mt-0.5 text-[15px] leading-snug ${noteClass}`}>
            {note}
          </T>
        )}
      </View>
      {end === undefined
        ? onPress && <Icon of={ChevronRight} size={18} className="text-tertiary" />
        : end}
    </>
  )
  const box = 'min-h-[60px] w-full flex-row items-center gap-3.5 px-5 py-2.5'

  const offers = swipe && {
    accessibilityActions: [{ name: swipe.label, label: swipe.label }],
    onAccessibilityAction: swipe.run,
  }

  if (!onPress)
    return (
      <View
        {...(offers && { accessible: true, accessibilityLabel: label, ...offers })}
        className={box}
      >
        {inside}
      </View>
    )

  return (
    <Press
      still
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel={label}
      {...offers}
      className={`${box} active:bg-state-hover`}
    >
      {inside}
    </Press>
  )
}

/** Something to do, in a sheet. */
export const ActionRow = ({
  icon,
  title,
  danger = false,
  onPress,
}: {
  icon: LucideIcon
  title: string
  danger?: boolean
  onPress: () => void
}) => (
  <Row
    lead={<Icon of={icon} className={danger ? 'text-status-danger' : 'text-secondary'} />}
    title={danger ? <T className="text-status-danger">{title}</T> : title}
    label={title}
    end={null}
    onPress={onPress}
  />
)

export function Heading({ children, end }: { children: string; end?: ReactNode }) {
  return (
    <View className="flex-row items-end justify-between px-5 pb-1 pt-7">
      <T accessibilityRole="header" className="shrink font-semibold">
        {children}
      </T>
      {end}
    </View>
  )
}
