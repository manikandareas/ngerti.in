import { useIsFocused } from 'expo-router'
import { View } from 'react-native'

import { copy } from '../../copy'
import { ago, day, daysTo } from '../../copy/time'
import { Intro, More, Page, Ready } from '../../kit/page'
import { Heading, Row } from '../../kit/rows'
import { Empty } from '../../kit/state'
import { useNow } from '../../kit/use-now'

import { said, useAudit } from './audit'

export function Audit() {
  const { status, rows, hasMore, loadMore, refetch } = useAudit()
  const words = copy().audit
  const now = useNow(60_000, useIsFocused())

  return (
    <Page title={words.title} refresh={refetch}>
      <Intro>{words.about}</Intro>
      <Ready status={status} onRetry={() => void refetch()}>
        {rows.map((row, i) => {
          const at = Date.parse(row.at)
          const before = rows[i - 1]
          const newDay = !before || daysTo(Date.parse(before.at), at) !== 0

          return (
            <View key={row.id}>
              {newDay && (
                <Heading>{daysTo(at, now) === 0 ? copy().chat.today : day(at, now)}</Heading>
              )}
              <Row
                title={said(row)}
                note={[row.actor, row.chat, daysTo(at, now) === 0 ? ago(at, now) : '']
                  .filter(Boolean)
                  .join(' · ')}
              />
            </View>
          )
        })}
        {!rows.length && <Empty>{words.none}</Empty>}
        {hasMore && <More load={loadMore} />}
      </Ready>
    </Page>
  )
}
