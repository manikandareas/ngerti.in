import { Building2, CalendarCheck, Code2, MessageCircle } from 'lucide-react-native'
import { Platform, View } from 'react-native'

import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import type { LucideIcon } from '../../kit/icon'
import type { TabTriggerSlotProps } from 'expo-router/ui'

const ICONS = { office: Building2, chats: MessageCircle, code: Code2, work: CalendarCheck } as const

export type TabName = keyof typeof ICONS

/** The bar itself. On iOS its middle stays free for the Talk button. */
export function TabBar({ children }: { children: React.ReactNode }) {
  const { bottom } = useInsets()

  return (
    <View
      accessibilityRole="tabbar"
      style={{ paddingBottom: bottom - 2 }}
      className="absolute inset-x-0 bottom-0 flex-row px-2.5 pt-2 ios:border-t ios:border-line-control/70 ios:bg-surface-sheet android:bg-surface-sunken"
    >
      {children}
    </View>
  )
}

export const TalkGap = () => (Platform.OS === 'ios' ? <View className="w-[84px]" /> : null)

export function Tab({
  name,
  badge = 0,
  isFocused = false,
  // The router's own style lays a tab out as a row.
  style: _,
  ...props
}: Omit<TabTriggerSlotProps, 'children'> & { name: TabName; badge?: number }) {
  const words = copy().tabs
  const icon: LucideIcon = ICONS[name]
  const ink = isFocused ? 'text-primary' : 'text-tertiary'

  return (
    <Press
      {...props}
      still
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={badge ? `${words[name]}, ${words.waiting(badge)}` : words[name]}
      className="min-h-[50px] flex-1 items-center justify-center gap-0.5"
    >
      <View
        className={`items-center justify-center android:h-8 android:w-[62px] android:rounded-[16px] ${
          isFocused ? 'android:bg-accent-primary/35' : ''
        }`}
      >
        <Icon of={icon} size={25} stroke={isFocused ? 2.2 : 1.7} className={ink} />
        {badge > 0 && (
          <View className="absolute -right-[11px] -top-[5px] h-[19px] min-w-[19px] items-center justify-center rounded-full bg-accent-primary px-[5px] android:right-[7px]">
            <T allowFontScaling={false} className="text-[12px] font-bold text-onattention">
              {badge > 99 ? '99+' : badge}
            </T>
          </View>
        )}
      </View>
      <T maxFontSizeMultiplier={1.3} numberOfLines={1} className={`text-[12px] font-medium ${ink}`}>
        {words[name]}
      </T>
    </Press>
  )
}
