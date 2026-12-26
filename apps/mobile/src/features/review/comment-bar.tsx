// What a thumb does with the part on screen: say something about it, or call it good.
import { Check, MessageSquare } from 'lucide-react-native'
import { useState } from 'react'
import { TextInput, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { BigButton, IconButton } from '../../kit/buttons'
import { useInsets } from '../../kit/insets'
import { BottomSheet } from '../../kit/sheet'
import { T } from '../../kit/text'

export function CommentBar({
  hidden,
  line,
  quote,
  onDismiss,
  said,
  onSay,
  onOkay,
  onSummary,
  summaryLabel,
}: {
  /** Keeps its height, so the pages above never change size. */
  hidden: boolean
  line?: number
  quote?: string
  onDismiss: () => void
  /** The comment that is already there. */
  said: string
  onSay: (text: string) => void
  onOkay: () => void
  onSummary: () => void
  summaryLabel: string
}) {
  const { bottom } = useInsets()
  const [draft, setDraft] = useState<string | null>(line === undefined ? null : said)
  const quiet = useCSSVariable('--color-tertiary')
  const words = copy().review

  function close() {
    setDraft(null)
    onDismiss()
  }
  if (hidden) return null

  return (
    <>
      <View
        style={{ paddingBottom: bottom }}
        className="flex-row gap-2.5 bg-surface-canvas px-4 pt-2"
      >
        <BigButton
          tone="quiet"
          icon={MessageSquare}
          className="flex-1 px-2"
          onPress={() => setDraft(said)}
        >
          {words.comment}
        </BigButton>
        <IconButton
          className="bg-surface-sunken self-center"
          icon={Check}
          label={words.okay}
          onPress={onOkay}
        />
        <BigButton className="flex-1 px-2" style={{ flexGrow: 1.25 }} onPress={onSummary}>
          {summaryLabel}
        </BigButton>
      </View>
      <BottomSheet
        open={draft !== null}
        title={line === undefined ? words.comment : words.aboutLine(line)}
        onClose={close}
      >
        <View className="gap-4 px-5">
          {!!quote && (
            <T selectable numberOfLines={3} className="font-mono text-[14px] text-secondary">
              {quote}
            </T>
          )}
          <TextInput
            autoFocus
            multiline
            value={draft ?? ''}
            onChangeText={setDraft}
            accessibilityLabel={words.comment}
            placeholder={words.about}
            placeholderTextColor={quiet}
            className="max-h-[180px] min-h-28 rounded-[16px] bg-surface-sunken px-4 py-3.5 text-[17px] text-primary"
          />
          <BigButton
            disabled={!said && !draft?.trim()}
            onPress={() => {
              onSay(draft?.trim() ?? '')
              close()
            }}
          >
            {said && !draft?.trim() ? words.removeComment : copy().deck.save}
          </BigButton>
        </View>
      </BottomSheet>
    </>
  )
}
