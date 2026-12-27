// What can go along with a message, and how freely the Bot may work here.
import { getDocumentAsync } from 'expo-document-picker'
import {
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
} from 'expo-image-picker'
import { AtSign, Camera, FileUp, Image, Shield } from 'lucide-react-native'
import { useRef } from 'react'
import { Alert, Linking } from 'react-native'

import { MAX_FILE_BYTES } from '../../api/files'
import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { Switch } from '../../kit/switch'

import { useFullAccess } from './full-access'

import type { Outgoing } from './types'
import type { LucideIcon } from '../../kit/icon'
import type { ImagePickerAsset } from 'expo-image-picker'

type File = Outgoing['files'][number]

const MOST = 20

const ofPhoto = ({ uri, fileName, fileSize, mimeType }: ImagePickerAsset): File => ({
  uri,
  // The camera names nothing.
  fileName: fileName ?? uri.split('/').at(-1) ?? 'photo.jpg',
  size: fileSize ?? 0,
  mediaType: mimeType,
})

async function takePhoto(): Promise<File[]> {
  const { granted, canAskAgain } = await requestCameraPermissionsAsync()

  if (!granted) {
    const words = copy()

    if (!canAskAgain)
      Alert.alert(words.connect.problems.camera, undefined, [
        { text: words.common.cancel, style: 'cancel' },
        { text: words.connect.scan.settings, onPress: () => void Linking.openSettings() },
      ])

    return []
  }

  return ((await launchCameraAsync({ quality: 0.85 })).assets ?? []).map(ofPhoto)
}

const pickPhotos = async (): Promise<File[]> =>
  (
    (
      await launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: MOST,
        quality: 0.85,
      })
    ).assets ?? []
  ).map(ofPhoto)

const pickFiles = async (): Promise<File[]> =>
  ((await getDocumentAsync({ multiple: true })).assets ?? []).map(
    ({ uri, name, size, mimeType }) => ({
      uri,
      fileName: name,
      size: size ?? 0,
      mediaType: mimeType,
    }),
  )

export function AddSheet({
  open,
  agentId,
  onFiles,
  onMention,
  onClose,
}: {
  open: boolean
  /** Whose Full Access this is. A group has no single one. */
  agentId?: string
  onFiles: (files: File[]) => void
  /** Only where there is someone to name. */
  onMention?: () => void
  onClose: () => void
}) {
  const access = useFullAccess(open ? agentId : undefined)
  const next = useRef<(() => void) | undefined>(undefined)
  const words = copy().chat

  async function add(pick: () => Promise<File[]>) {
    const picked = await pick().catch(() => {
      snack.show({ text: words.pickFailed })

      return []
    })
    const big = picked.find(({ size }) => size > MAX_FILE_BYTES)

    if (big) snack.show({ text: words.tooBig(big.fileName) })
    onFiles(picked.filter(({ size }) => size <= MAX_FILE_BYTES))
  }
  // iOS shows one thing at a time, so the picker waits until this sheet is gone.
  const then = (run: () => void) => () => {
    next.current = run
    onClose()
  }
  const set = (on: boolean) =>
    void access.set(on).catch(() => snack.show({ text: words.fullFailed }))
  const line = (icon: LucideIcon, title: string, note: string, run: () => void) => (
    <Row
      lead={<Icon of={icon} size={23} className="text-secondary" />}
      title={title}
      note={note}
      onPress={then(run)}
    />
  )

  return (
    <BottomSheet
      open={open}
      title={words.add}
      onClose={onClose}
      onGone={() => {
        next.current?.()
        next.current = undefined
      }}
    >
      {line(Camera, words.camera, words.cameraNote, () => void add(takePhoto))}
      {line(Image, words.photos, words.photosNote(MOST), () => void add(pickPhotos))}
      {line(FileUp, words.files, words.filesNote, () => void add(pickFiles))}
      {onMention && line(AtSign, words.mention, words.mentionNote, onMention)}
      {access.known && (
        <Row
          lead={<Icon of={Shield} size={23} className="text-secondary" />}
          title="Full Access"
          note={access.on ? words.fullOn : words.fullOff}
          end={
            <Switch
              label="Full Access"
              on={access.on}
              onChange={(on) => {
                if (!on) return set(false)
                Alert.alert(words.fullAsk, words.fullAskNote, [
                  { text: copy().common.cancel, style: 'cancel' },
                  { text: words.fullTurnOn, style: 'destructive', onPress: () => set(true) },
                ])
              }}
            />
          }
        />
      )}
    </BottomSheet>
  )
}
