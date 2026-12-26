// The Board one column at a time. A card is held to pick it up, and put down in another column.
import { ChevronDown } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { FlatList, RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native'

import { copy } from '../../copy'
import { Choice } from '../../kit/choice'
import { haptics } from '../../kit/haptics'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { usePull } from '../../kit/pull'
import { BottomSheet } from '../../kit/sheet'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { T } from '../../kit/text'

import { firstColumn, useBoard } from './board'
import { Hand, put, Ticket, TicketSheet } from './ticket'

import type { Card, Column } from './board'

export function BoardView() {
  const { boards, board, columns, status, choose, refresh, canMove } = useBoard()
  const [choosing, setChoosing] = useState(false)
  const words = copy().work

  if (status === 'loading') return <LoadingRows rows={4} />
  if (status === 'failed') return <Failed onRetry={() => void refresh()} />
  if (!columns.length) return <Empty>{words.noBoard}</Empty>
  const name = boards.find(({ id }) => id === board)?.name ?? ''

  return (
    <View className="flex-1">
      {boards.length > 1 && (
        <Press
          onPress={() => setChoosing(true)}
          accessibilityLabel={`${name}. ${words.changeBoard}`}
          className="mx-5 mt-2 min-h-11 flex-row items-center gap-1.5 self-start"
        >
          <T numberOfLines={1} className="shrink text-[15px] font-medium text-secondary">
            {name}
          </T>
          <Icon of={ChevronDown} size={16} className="text-tertiary" />
        </Press>
      )}
      <Columns key={board} columns={columns} refresh={refresh} canMove={canMove} />
      <BottomSheet open={choosing} title={words.boards} onClose={() => setChoosing(false)}>
        <View accessibilityRole="radiogroup" className="gap-2.5 px-6 pb-2">
          {boards.map(({ id, name: title, description }) => (
            <Choice
              key={id}
              on={id === board}
              title={title}
              note={description ?? undefined}
              onPress={() => {
                choose(id)
                setChoosing(false)
              }}
            />
          ))}
        </View>
      </BottomSheet>
    </View>
  )
}

function Columns({
  columns,
  refresh,
  canMove,
}: {
  columns: Column[]
  refresh: () => Promise<unknown>
  canMove: boolean
}) {
  const { width } = useWindowDimensions()
  const { tabs: clear } = useInsets()
  const pull = usePull(refresh)
  const pages = useRef<FlatList<Column>>(null)
  const [start] = useState(() => firstColumn(columns))
  const [at, setAt] = useState(start)
  const [picked, setHeld] = useState<Card | null>(null)
  const held = canMove ? picked : null

  if (!canMove && picked) setHeld(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const column = columns[at] ?? columns[0]
  const open = columns.flatMap(({ cards }) => cards).find(({ id }) => id === openId)
  const words = copy().work

  return (
    <View className="flex-1">
      <Tabs
        columns={columns}
        at={at}
        onChoose={(index) => pages.current?.scrollToIndex({ index, animated: true })}
      />
      <FlatList
        ref={pages}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        data={columns}
        keyExtractor={({ id }) => id}
        initialScrollIndex={start}
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
        scrollEventThrottle={16}
        onScroll={({ nativeEvent }) => {
          const index = Math.round(nativeEvent.contentOffset.x / width)

          setAt(Math.min(columns.length - 1, Math.max(0, index)))
        }}
        renderItem={({ item }) => (
          <FlatList
            style={{ width }}
            data={item.cards.filter(({ id }) => id !== held?.id)}
            keyExtractor={({ id }) => id}
            refreshControl={<RefreshControl {...pull} />}
            contentContainerStyle={{
              gap: 12,
              paddingHorizontal: 20,
              paddingTop: 16,
              paddingBottom: clear + (held ? 170 : 80),
            }}
            ListEmptyComponent={<Empty>{words.emptyColumn}</Empty>}
            renderItem={({ item: card }) => (
              <Ticket
                card={card}
                onOpen={() => setOpenId(card.id)}
                onHold={
                  canMove
                    ? () => {
                        haptics.threshold()
                        setHeld(card)
                      }
                    : undefined
                }
              />
            )}
          />
        )}
      />
      {held && column && (
        <Hand
          card={held}
          to={column}
          onCancel={() => setHeld(null)}
          onPut={() => {
            setHeld(null)
            if (column.id !== held.column)
              void put(
                held,
                column,
                columns.find(({ id }) => id === held.column),
              )
          }}
        />
      )}
      <TicketSheet
        card={open}
        columns={columns}
        canMove={canMove}
        onClose={() => setOpenId(null)}
      />
    </View>
  )
}

function Tabs({
  columns,
  at,
  onChoose,
}: {
  columns: Column[]
  at: number
  onChoose: (index: number) => void
}) {
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const places = useRef<number[]>([])

  useEffect(() => {
    strip.current?.scrollTo({ x: Math.max(0, (places.current[at] ?? 0) - 20), animated: true })
  }, [at])

  return (
    <ScrollView
      ref={strip}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      className="shrink-0 grow-0"
      contentContainerClassName="gap-6 px-5 pt-3"
    >
      {columns.map(({ id, name, cards }, i) => (
        <Press
          key={id}
          still
          haptic={i !== at}
          accessibilityRole="tab"
          accessibilityState={{ selected: i === at }}
          onLayout={({ nativeEvent }) => {
            places.current[i] = nativeEvent.layout.x
          }}
          onPress={() => onChoose(i)}
          className={`min-h-11 justify-center border-b-[3px] ${
            i === at ? 'border-accent-primary' : 'border-transparent'
          }`}
        >
          <T
            className={i === at ? 'font-semibold' : 'text-tertiary'}
          >{`${name} ${cards.length}`}</T>
        </Press>
      ))}
    </ScrollView>
  )
}
