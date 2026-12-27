import { useIsFocused } from 'expo-router'
import { File, FileArchive, FileImage, FileText, FileVideo } from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { bytes } from '../../copy/size'
import { ago, daysTo } from '../../copy/time'
import { Icon } from '../../kit/icon'
import { Intro, Page, Ready } from '../../kit/page'
import { Heading, Row } from '../../kit/rows'
import { Empty } from '../../kit/state'
import { useNow } from '../../kit/use-now'
import { useDocument } from '../chat/document'

import { useFiles } from './files'
import { say } from './say'

import type { FileRow } from './files'
import type { LucideIcon } from '../../kit/icon'

const KINDS: [RegExp, LucideIcon][] = [
  [/^image\//, FileImage],
  [/^video\//, FileVideo],
  [/zip|tar|compressed/, FileArchive],
  [/(?:^text\/)|pdf|word|sheet|presentation/, FileText],
]
const iconOf = (type: string | null) => KINDS.find(([kind]) => kind.test(type ?? ''))?.[1] ?? File

type Age = 'today' | 'week' | 'older'

function ageOf({ createdAt }: FileRow, now: number): Age {
  const days = -daysTo(Date.parse(createdAt), now)

  return days < 1 ? 'today' : days < 7 ? 'week' : 'older'
}

export function FilesPage() {
  const files = useFiles()
  const document = useDocument()
  const { status, rows, refetch } = files
  const spinner = useCSSVariable('--color-tertiary') as string
  const [opening, setOpening] = useState<string | null>(null)
  const words = copy().files
  const now = useNow(60_000, useIsFocused())
  const newest = [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

  async function show(row: FileRow) {
    if (opening) return
    setOpening(row.id)
    const shared = files
      .open(row)
      .then((uri) => document.open(uri, row.name, row.type ?? undefined))

    await say(shared, { failed: copy().chat.fileFailed(row.name) })
    setOpening(null)
  }

  return (
    <>
      <Page title={words.title} refresh={refetch}>
        <Intro>{words.about}</Intro>
        <Ready status={status} onRetry={() => void refetch()}>
          {(['today', 'week', 'older'] as const).map((age) => {
            const mine = newest.filter((row) => ageOf(row, now) === age)

            if (!mine.length) return null

            return (
              <View key={age}>
                <Heading>{words.ages[age]}</Heading>
                {mine.map((row) => (
                  <Row
                    key={row.id}
                    lead={
                      <View className="size-11 items-center justify-center rounded-[12px] bg-surface-sunken">
                        {opening === row.id ? (
                          <ActivityIndicator color={spinner} />
                        ) : (
                          <Icon of={iconOf(row.type)} className="text-secondary" />
                        )}
                      </View>
                    }
                    title={row.name}
                    note={[
                      row.size === null ? '' : bytes(row.size),
                      ago(Date.parse(row.createdAt), now),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    onPress={() => void show(row)}
                  />
                ))}
              </View>
            )
          })}
          {!rows.length && <Empty>{words.none}</Empty>}
        </Ready>
      </Page>
      {document.sheet}
    </>
  )
}
