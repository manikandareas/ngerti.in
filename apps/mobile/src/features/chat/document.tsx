import { shareAsync } from 'expo-sharing'
import { useEffect, useRef, useState } from 'react'
import { Modal, Platform, ScrollView, View } from 'react-native'

import { previewText } from '../../api/files'
import { copy } from '../../copy'
import { NavBar } from '../../kit/bars'
import { BigButton } from '../../kit/buttons'
import { useInsets } from '../../kit/insets'
import { Markdown } from '../../kit/markdown'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

type Document = {
  name: string
  text: string
  share: () => Promise<void>
}

export function DocumentReader({
  title,
  note,
  text,
  markdown,
  action,
  onAction,
  onClose,
}: {
  title: string
  note?: string
  text: string
  markdown: boolean
  action: string
  onAction: () => void
  onClose: () => void
}) {
  const { bottom } = useInsets()
  const [visible, setVisible] = useState(true)
  const next = useRef(onClose)

  function dismiss() {
    setVisible(false)
  }
  // The share sheet and decision deck can present only after the reader has left.
  useEffect(() => {
    if (!visible && Platform.OS !== 'ios') next.current()
  }, [visible])

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={dismiss}
      onDismiss={Platform.OS === 'ios' ? () => next.current() : undefined}
    >
      <View className="flex-1 bg-surface-canvas" onAccessibilityEscape={dismiss}>
        <NavBar title={title} note={note} onBack={dismiss} />
        <ScrollView className="grow-0 shrink" contentContainerClassName="px-4 pt-3 pb-1">
          <View className="rounded-[22px] border border-line-control/70 bg-surface-sheet px-5 py-6 shadow-[0_4px_18px_rgba(0,0,0,0.05)]">
            {markdown ? (
              <Markdown selectable size={17}>
                {text}
              </Markdown>
            ) : (
              <T selectable className="text-[16px] leading-6">
                {text}
              </T>
            )}
          </View>
        </ScrollView>
        <View className="px-4 pt-3" style={{ paddingBottom: bottom + 8 }}>
          <BigButton
            onPress={() => {
              next.current = onAction
              dismiss()
            }}
          >
            {action}
          </BigButton>
        </View>
      </View>
    </Modal>
  )
}

export function useDocument() {
  const [doc, setDoc] = useState<Document>()

  async function open(uri: string, name: string, mimeType?: string) {
    const share = () => shareAsync(uri, { mimeType, dialogTitle: name })
    const text = await previewText(uri, name)

    if (!text) return share()
    setDoc({ name, text, share })
  }

  const sheet = doc && (
    <DocumentReader
      title={doc.name}
      text={doc.text}
      markdown={/\.(md|markdown)$/i.test(doc.name)}
      action={copy().chat.share}
      onClose={() => setDoc(undefined)}
      onAction={() => {
        setDoc(undefined)
        void doc.share().catch(() => snack.show({ text: copy().chat.fileFailed(doc.name) }))
      }}
    />
  )

  return { open, sheet }
}
