// What a thumb does with the part on screen: say something about it, or call it good.
import { Check, MessageSquare } from 'lucide-react-native'
import { useState } from 'react'
import { TextInput, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { useInsets } from '../../kit/insets'

/** The sticky view already clears the home indicator while the keyboard is open. */
export function CommentBar({
  hidden,
  line,
  said,
  onSay,
  onOkay,
}: {
  /** Keeps its height, so the pages above never change size. */
  hidden: boolean
  line?: number
  /** The comment that is already there. */
  said: string
  onSay: (text: string) => void
  onOkay: () => void
}) {
  const { bottom } = useInsets()
  const [draft, setDraft] = useState<string | null>(null)
  const quiet = useCSSVariable('--color-tertiary')
  const words = copy().review
  const say = () => {
    onSay(draft?.trim() ?? '')
    setDraft(null)
  }

  return (
    <KeyboardStickyView offset={{ opened: bottom - 8 }}>
      <View
        style={{ paddingBottom: bottom, opacity: hidden ? 0 : 1 }}
        pointerEvents={hidden ? 'none' : 'auto'}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        className="flex-row gap-2.5 bg-surface-canvas px-4 pt-2"
      >
        {draft === null ? (
          <>
            <BigButton
              tone="quiet"
              icon={MessageSquare}
              className="flex-1"
              onPress={() => setDraft(said)}
            >
              {line === undefined ? words.comment : words.line(line)}
            </BigButton>
            <BigButton icon={Check} className="flex-1" onPress={onOkay}>
              {words.okay}
            </BigButton>
          </>
        ) : (
          <>
            <TextInput
              autoFocus
              multiline
              value={draft}
              onChangeText={setDraft}
              onBlur={() => draft.trim() === said && setDraft(null)}
              accessibilityLabel={words.comment}
              placeholder={line === undefined ? words.about : words.aboutLine(line)}
              placeholderTextColor={quiet}
              className="max-h-[140px] min-h-[52px] flex-1 rounded-[16px] bg-surface-sunken px-4 py-3.5 text-[17px] text-primary"
            />
            <BigButton onPress={say}>{copy().deck.save}</BigButton>
          </>
        )}
      </View>
    </KeyboardStickyView>
  )
}
