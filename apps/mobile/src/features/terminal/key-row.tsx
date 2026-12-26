import { ArrowBigUp } from 'lucide-react-native'
import { View } from 'react-native'
import { useKeyboardState } from 'react-native-keyboard-controller'

import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

const KEYS = ['esc', 'tab', 'ctrl', '/', '|', '-', '~', 'up'] as const

/** `ctrl` holds for the next key only. */
export function KeyRow({ ctrl, onKey }: { ctrl: boolean; onKey: (key: string) => void }) {
  const { bottom } = useInsets()
  const typing = useKeyboardState(({ isVisible }) => isVisible)

  return (
    <View
      style={{ paddingBottom: typing ? 8 : bottom }}
      className="flex-row gap-1.5 bg-surface-canvas px-2 pt-2"
    >
      {KEYS.map((key) => {
        const held = key === 'ctrl' && ctrl

        return (
          <Press
            key={key}
            haptic
            accessibilityLabel={key === 'up' ? copy().terminal.previous : key}
            accessibilityState={key === 'ctrl' ? { selected: ctrl } : undefined}
            onPress={() => onKey(key)}
            className={`min-h-11 flex-1 items-center justify-center rounded-[10px] ${held ? 'bg-action-primary' : 'bg-surface-sunken'}`}
          >
            {key === 'up' ? (
              <Icon of={ArrowBigUp} size={18} />
            ) : (
              <T
                maxFontSizeMultiplier={1.2}
                className={`font-mono text-[14px] ${held ? 'text-inverse' : ''}`}
              >
                {key}
              </T>
            )}
          </Press>
        )
      })}
    </View>
  )
}
