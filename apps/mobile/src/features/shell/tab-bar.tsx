import { useRouter } from 'expo-router'
import { CodeXml, ListChecks, MessageCircle } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Keyboard, View } from 'react-native'

import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { Selection } from '../../kit/segmented'
import { NewCode } from '../code/new-code'
import { useDecisions } from '../deck/use-decisions'
import { newTask } from '../talk/new-task'
import { Talk } from '../talk/talk'

import { StartSheet } from './start-sheet'

import type { TabTriggerSlotProps } from 'expo-router/ui'

const ICONS = { chats: MessageCircle, work: ListChecks, code: CodeXml } as const

export type TabName = keyof typeof ICONS

export function ChatDock() {
  const router = useRouter()
  const { waiting } = useDecisions()

  return (
    <Dock active="chats">
      <Tab name="chats" isFocused onPress={() => router.dismissTo('/')} />
      <Tab name="work" badge={waiting.length} onPress={() => router.dismissTo('/work')} />
      <Tab name="code" onPress={() => router.dismissTo('/code')} />
    </Dock>
  )
}

export function Dock({ active, children }: { active: TabName; children: React.ReactNode }) {
  const [keyboard, setKeyboard] = useState(false)
  const [open, setOpen] = useState(false)
  const words = copy()

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false))

    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

  return (
    <>
      <View pointerEvents="box-none" className={keyboard ? 'hidden' : 'absolute inset-0'}>
        <TabBar active={active}>{children}</TabBar>
        <Talk
          label={
            active === 'work'
              ? words.talk.title
              : active === 'code'
                ? words.mobile.newCode
                : words.mobile.start
          }
          onTap={active === 'work' ? newTask.write : () => setOpen(true)}
        />
      </View>
      {active === 'code' ? (
        <NewCode open={open} onClose={() => setOpen(false)} />
      ) : (
        <StartSheet open={open} onClose={() => setOpen(false)} />
      )}
    </>
  )
}

function TabBar({ active, children }: { active: TabName; children: React.ReactNode }) {
  const { bottom } = useInsets()

  return (
    <View
      accessibilityRole="tabbar"
      style={{ bottom }}
      className="absolute left-4 right-[86px] h-[60px] flex-row rounded-full border border-line-control bg-surface-sheet/95 p-1 shadow-[0_3px_14px_rgba(0,0,0,0.09)]"
    >
      <Selection
        index={Object.keys(ICONS).indexOf(active)}
        count={3}
        className="bg-state-selected"
      />
      {children}
    </View>
  )
}

export function Tab({
  name,
  badge = 0,
  isFocused = false,
  style: _,
  ...props
}: Omit<TabTriggerSlotProps, 'children'> & { name: TabName; badge?: number }) {
  const words = copy().tabs

  return (
    <Press
      {...props}
      still
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={badge ? `${words[name]}, ${words.waiting(badge)}` : words[name]}
      className="flex-1 items-center justify-center rounded-full active:bg-state-hover"
    >
      <View>
        <Icon
          of={ICONS[name]}
          size={25}
          stroke={isFocused ? 2.2 : 1.8}
          className={isFocused ? 'text-primary' : 'text-secondary'}
        />
        {badge > 0 && (
          <View className="absolute -right-1 -top-1 size-2.5 rounded-full bg-accent-primary" />
        )}
      </View>
    </Press>
  )
}
