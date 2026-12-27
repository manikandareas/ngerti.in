import { useIsFocused } from 'expo-router'
import { Trash2 } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'

import { copy } from '../../copy'
import { ago } from '../../copy/time'
import { Intro, More, Page, Ready } from '../../kit/page'
import { Row } from '../../kit/rows'
import { Segmented } from '../../kit/segmented'
import { Empty } from '../../kit/state'
import { SwipeRow } from '../../kit/swipe-row'
import { useNow } from '../../kit/use-now'

import { useMemory } from './memory'
import { say } from './say'

type Scope = 'personal' | 'team'

export function Memory() {
  const [scope, setScope] = useState<Scope>('personal')
  const memory = useMemory(scope)
  const { status, rows, canForget, hasMore, loadMore, refetch } = memory
  const now = useNow(60_000, useIsFocused())
  const words = copy().memory
  const restore = (id: string) => void say(memory.restore(id), { failed: words.restoreFailed })
  const forget = (id: string) =>
    void say(memory.forget(id), {
      done: words.forgotten,
      failed: words.failed,
      undo: () => restore(id),
    })

  return (
    <Page title={words.title} refresh={refetch}>
      <Intro>{canForget ? words.about : words.aboutTeam}</Intro>
      <View className="py-2">
        <Segmented
          label={words.whose}
          options={[
            ['personal', words.personal],
            ['team', words.team],
          ]}
          value={scope}
          onChange={setScope}
        />
      </View>
      <Ready status={status} onRetry={() => void refetch()}>
        {rows.map(({ id, title, text, updatedAt }) => {
          const row = (
            <Row
              title={title || text}
              note={title ? text : ago(Date.parse(updatedAt), now)}
              lines={4}
              end={null}
            />
          )

          return canForget ? (
            <SwipeRow
              key={id}
              action={words.forget}
              icon={Trash2}
              tone="danger"
              onAction={() => forget(id)}
            >
              {row}
            </SwipeRow>
          ) : (
            <View key={id}>{row}</View>
          )
        })}
        {!rows.length && <Empty>{words.none}</Empty>}
        {hasMore && <More load={loadMore} />}
      </Ready>
    </Page>
  )
}
