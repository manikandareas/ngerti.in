import { useQuery } from '@tanstack/react-query'
import { shareAsync } from 'expo-sharing'
import { FileText } from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { download } from '../../api/files'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { bytes } from '../../copy/size'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

import { useDocument } from './document'
import { isPicture, Picture, PictureSpace } from './picture'

import type { Part } from './transcript'

export type FilePart = Extract<Part, { type: 'file' }>

export function FileTile({ file, sessionId }: { file: FilePart; sessionId: string }) {
  const active = useServer()
  const document = useDocument()
  const [opening, setOpening] = useState(false)
  const spinner = useCSSVariable('--color-tertiary') as string
  const { fileName, size, mediaType, groupId, url } = file
  const words = copy().chat
  const name = fileName ?? words.file
  const get = () => {
    if (!active) throw new Error('There is no server to read from.')

    return download(active.api, active.server, sessionId, { groupId, url, fileName })
  }
  const { data: preview, isLoading } = useQuery({
    queryKey: [active?.server.id, 'file', sessionId, groupId ?? url, fileName],
    queryFn: get,
    enabled: isPicture(file) && active !== null,
    staleTime: Infinity,
    // The phone may empty its cache folder, so the place is not remembered over a restart.
    meta: { secret: true },
  })

  async function open() {
    if (opening) return
    setOpening(true)
    try {
      if (preview) await shareAsync(preview, { mimeType: mediaType, dialogTitle: name })
      else await document.open(await get(), name, mediaType)
    } catch {
      snack.show({ text: words.fileFailed(name) })
    } finally {
      setOpening(false)
    }
  }

  if (preview) return <Picture uri={preview} name={name} onShare={() => void open()} />
  if (isLoading) return <PictureSpace />

  return (
    <>
      <Press
        onPress={() => void open()}
        accessibilityLabel={size === undefined ? name : `${name}, ${bytes(size)}`}
        className="my-1 min-h-11 flex-row items-center gap-3 rounded-[12px] bg-surface-sheet p-3"
      >
        {opening ? (
          <ActivityIndicator color={spinner} />
        ) : (
          <Icon of={FileText} size={24} className="text-link" />
        )}
        <View className="shrink">
          <T numberOfLines={1} ellipsizeMode="middle" className="text-[15px] font-medium">
            {name}
          </T>
          {size !== undefined && <T className="text-[13px] text-tertiary">{bytes(size)}</T>}
        </View>
      </Press>
      {document.sheet}
    </>
  )
}
