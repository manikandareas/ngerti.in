// A picture in a message, and the same picture on its own over the whole screen.

import { Share, X } from 'lucide-react-native'
import { useState } from 'react'
import { Image, Modal, ScrollView, useWindowDimensions, View } from 'react-native'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

const MOST_BYTES = 10 * 1024 * 1024
/** How far down a picture is pulled before it closes. */
const PULL = 70

type Named = { fileName?: string; size?: number; mediaType?: string }

/** An upload is stored under its name alone, without what kind of file it is. */
export const isPicture = ({ fileName = '', size = 0, mediaType }: Named): boolean =>
  size < MOST_BYTES &&
  (mediaType
    ? mediaType.startsWith('image/')
    : /\.(?:jpe?g|png|gif|webp|heic|heif)$/i.test(fileName))

const box = 'w-[236px] rounded-[14px] bg-surface-sunken'

/** Holds the place while the picture is on its way, so the messages below do not jump twice. */
export const PictureSpace = () => <View className={`my-1 aspect-[4/3] ${box}`} />

export function Picture({
  uri,
  name,
  onShare,
  disabled,
}: {
  uri: string
  name: string
  /** Missing while the picture is still being sent: it is only on this phone. */
  onShare?: () => void
  /** The bubble takes the press: it offers what to do with a message that was refused. */
  disabled?: boolean
}) {
  const [ratio, setRatio] = useState(4 / 3)
  const [open, setOpen] = useState(false)

  return (
    <>
      <Press
        disabled={disabled}
        onPress={() => setOpen(true)}
        accessibilityRole="imagebutton"
        accessibilityLabel={name}
        className="my-1"
      >
        <Image
          resizeMethod="resize"
          source={{ uri }}
          accessibilityIgnoresInvertColors
          onLoad={({ nativeEvent: { source } }) => {
            if (source.height) setRatio(Math.max(0.6, Math.min(2, source.width / source.height)))
          }}
          style={{ aspectRatio: ratio }}
          className={box}
        />
      </Press>
      {open && <Viewer uri={uri} name={name} onShare={onShare} onClose={() => setOpen(false)} />}
    </>
  )
}

function Viewer({
  uri,
  name,
  onShare,
  onClose,
}: {
  uri: string
  name: string
  onShare?: () => void
  onClose: () => void
}) {
  const { width, height } = useWindowDimensions()

  return (
    <Modal animationType="fade" transparent statusBarTranslucent onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/45">
        <View
          className="overflow-hidden rounded-t-[28px] bg-surface-sheet"
          style={{ height: height * 0.8 }}
        >
          {/* shortcut: Android cannot zoom a scroll view; give it a pinch gesture in wave 5. */}
          <ScrollView
            maximumZoomScale={5}
            centerContent
            alwaysBounceVertical
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            onScrollEndDrag={({ nativeEvent: { contentOffset, zoomScale } }) => {
              if ((zoomScale ?? 1) <= 1 && Math.abs(contentOffset.y) > PULL) onClose()
            }}
          >
            <Image
              source={{ uri }}
              accessibilityLabel={name}
              accessibilityIgnoresInvertColors
              resizeMode="contain"
              style={{ width, height: height * 0.8 }}
            />
          </ScrollView>
          <View
            style={{ top: 14 }}
            className="absolute inset-x-4 flex-row items-center gap-3 rounded-full bg-surface-canvas px-3"
          >
            <T className="flex-1 font-semibold" numberOfLines={1}>
              {name}
            </T>
            <IconButton
              icon={X}
              label={copy().common.close}
              onPress={onClose}
              className="bg-surface-sunken"
            />
            {onShare && (
              <IconButton
                icon={Share}
                label={copy().chat.share}
                onPress={onShare}
                className="bg-surface-sunken"
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  )
}
