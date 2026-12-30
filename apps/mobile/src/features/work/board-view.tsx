import { Plus, ChevronDown, CircleDashed, CircleCheck } from 'lucide-react-native'
import { useState } from 'react'
import { SectionList, View } from 'react-native'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Choice } from '../../kit/choice'
import { haptics } from '../../kit/haptics'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { usePull } from '../../kit/pull'
import { BottomSheet } from '../../kit/sheet'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { T } from '../../kit/text'

import { useBoard } from './board'
import { NewTicket } from './new-ticket'
import { Ticket, TicketSheet } from './ticket'

import type { Column } from './board'

export function BoardView() {
  const { boards, board, columns, status, choose, refresh, canMove } = useBoard()
  const [creating, setCreating] = useState<string>()
  const [choosing, setChoosing] = useState(false)
  const words = copy().work

  if (status === 'loading') return <LoadingRows rows={4} />
  if (status === 'failed') return <Failed onRetry={() => void refresh()} />
  if (!columns.length) return <Empty>{words.noBoard}</Empty>
  const name = boards.find(({ id }) => id === board)?.name ?? ''

  return (
    <View className="flex-1">
      <View className="flex-row items-center">
        <View className="flex-1">
          {boards.length === 1 ? (
            <T className="mx-5 mt-4 text-[21px] font-semibold">{name}</T>
          ) : (
            <Press
              onPress={() => setChoosing(true)}
              accessibilityLabel={`${name}. ${words.changeBoard}`}
              className="mx-5 mt-2 min-h-11 flex-row items-center gap-1.5 self-start"
            >
              <T numberOfLines={1} className="shrink text-[21px] font-semibold">
                {name}
              </T>
              <Icon of={ChevronDown} size={16} className="text-tertiary" />
            </Press>
          )}
        </View>
        {canMove && (
          <IconButton
            icon={Plus}
            label={copy().mobile.newTicket}
            className="mr-3 mt-2"
            onPress={() => setCreating(board)}
          />
        )}
      </View>
      {canMove && board && creating === board && (
        <NewTicket
          board={board}
          columns={columns}
          initial={boards.find((b) => b.id === board)?.default_project_id}
          close={() => setCreating(undefined)}
        />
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
  const { clear } = useInsets()
  const pull = usePull(refresh)
  const [selected, select] = useState<{ id: string; moving: boolean }>()
  const open = columns.flatMap((c) => c.cards).find((card) => card.id === selected?.id)

  return (
    <>
      <SectionList
        sections={columns.map((c) => ({ ...c, data: c.cards, key: c.id }))}
        keyExtractor={(card) => card.id}
        stickySectionHeadersEnabled={false}
        {...pull}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: clear }}
        renderSectionHeader={({ section }) => (
          <View className="mb-1 mt-5 flex-row items-center gap-2">
            <Icon
              of={
                section.cards.length && section.cards.every((c) => c.state === 'done')
                  ? CircleCheck
                  : CircleDashed
              }
              size={16}
              className="text-secondary"
            />
            <T className="text-[14px] font-medium text-secondary">
              {section.name} · {section.cards.length}
            </T>
          </View>
        )}
        renderSectionFooter={({ section }) =>
          !section.cards.length ? (
            <T className="py-2 text-[14px] text-tertiary">{copy().work.emptyColumn}</T>
          ) : null
        }
        renderItem={({ item }) => (
          <Ticket
            card={item}
            onOpen={() => select({ id: item.id, moving: false })}
            onHold={
              canMove
                ? () => {
                    haptics.threshold()
                    select({ id: item.id, moving: true })
                  }
                : undefined
            }
          />
        )}
      />
      <TicketSheet
        card={open}
        moving={selected?.moving}
        columns={columns}
        canMove={canMove}
        onClose={() => select(undefined)}
      />
    </>
  )
}
