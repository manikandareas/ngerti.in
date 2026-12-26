import { Check, SunMoon } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'
import { useUniwind } from 'uniwind'

import { copy } from '../../copy'
import { Choice } from '../../kit/choice'
import { Icon } from '../../kit/icon'
import { Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { setTheme, themes } from '../../kit/theme'

export function ThemeRow() {
  const { theme, hasAdaptiveThemes } = useUniwind()
  const current = hasAdaptiveThemes || theme === 'stage' ? 'system' : theme
  const [open, setOpen] = useState(false)
  const words = copy().account.theme

  return (
    <>
      <Row
        lead={<Icon of={SunMoon} size={22} className="text-secondary" />}
        title={words.title}
        label={`${words.title}, ${words[current]}`}
        end={<T className="text-[15px] text-secondary">{words[current]}</T>}
        onPress={() => setOpen(true)}
      />
      <BottomSheet open={open} title={words.title} onClose={() => setOpen(false)}>
        <View className="gap-2 px-5" accessibilityRole="radiogroup">
          {themes.map((value) => (
            <Choice
              key={value}
              title={words[value]}
              on={current === value}
              end={current === value && <Icon of={Check} size={20} />}
              onPress={() => {
                setOpen(false)
                try {
                  setTheme(value)
                } catch {
                  snack.show({ text: words.failed })
                }
              }}
            />
          ))}
        </View>
      </BottomSheet>
    </>
  )
}
