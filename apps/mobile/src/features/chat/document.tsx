import { shareAsync } from 'expo-sharing'
import { useState } from 'react'
import { View } from 'react-native'

import { previewText } from '../../api/files'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

type Document = {
  name: string
  text: string
  share: () => Promise<void>
  closing?: 'dismiss' | 'share'
}

export function useDocument() {
  const [doc, setDoc] = useState<Document>()

  async function open(uri: string, name: string, mimeType?: string) {
    const share = () => shareAsync(uri, { mimeType, dialogTitle: name })
    const text = await previewText(uri, name)

    if (!text) return share()
    setDoc({ name, text, share })
  }

  function closed() {
    setDoc(undefined)
    if (doc?.closing === 'share') {
      void doc.share().catch(() => snack.show({ text: copy().chat.fileFailed(doc.name) }))
    }
  }

  const sheet = doc && (
    <BottomSheet
      open={!doc.closing}
      title={doc.name}
      onClose={() => setDoc({ ...doc, closing: 'dismiss' })}
      onGone={closed}
    >
      <View className="gap-4 px-5 pb-4">
        <T selectable className="rounded-2xl bg-surface-sunken p-4 text-[16px] leading-6">
          {doc.text}
        </T>
        <BigButton onPress={() => setDoc({ ...doc, closing: 'share' })}>
          {copy().chat.share}
        </BigButton>
      </View>
    </BottomSheet>
  )

  return { open, sheet }
}
