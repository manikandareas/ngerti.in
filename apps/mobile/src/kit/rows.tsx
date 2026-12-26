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
  drawer = false,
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
  drawer?: boolean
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
        <T
          numberOfLines={lines}
          className={
            drawer ? 'text-[16px] leading-snug' : 'font-medium leading-snug tracking-[-0.3px]'
          }
        >
          {title}
        </T>
        {note !== undefined && note !== '' && (
          <T numberOfLines={lines} className={`mt-0.5 text-[14px] leading-snug ${noteClass}`}>
            {note}
          </T>
        )}
      </View>
      {end === undefined
        ? onPress && <Icon of={ChevronRight} size={18} className="text-tertiary" />
        : end}
    </>
  )
  const box = drawer
    ? 'min-h-[52px] w-full flex-row items-center gap-[13px] rounded-[15px] px-2.5 py-[9px]'
    : 'min-h-[52px] w-full flex-row items-center gap-[13px] px-[19px] py-[11px]'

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
    end={danger ? null : undefined}
    onPress={onPress}
  />
)

export function Heading({ children, end }: { children: string; end?: ReactNode }) {
  return (
    <View className="flex-row items-end justify-between px-5 pb-1 pt-4">
      <T accessibilityRole="header" className="shrink text-[14px] font-medium text-secondary">
        {children}
      </T>
      {end}
    </View>
  )
}
