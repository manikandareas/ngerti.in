// A Bot's own page: what it looks after, and how it works.
import { useRouter } from 'expo-router'
import {
  Brain,
  CalendarClock,
  Cpu,
  Ellipsis,
  MessageCircle,
  Monitor,
  NotebookPen,
  Target,
} from 'lucide-react-native'
import { useState } from 'react'
import { useWindowDimensions, View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { BigButton, IconButton } from '../../kit/buttons'
import { Sprite } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { Page, Ready } from '../../kit/page'
import { ProviderIcon } from '../../kit/provider-icon'
import { Heading, Row } from '../../kit/rows'
import { Empty } from '../../kit/state'
import { Switch } from '../../kit/switch'
import { T } from '../../kit/text'
import { chatWith } from '../chat/bots'
import { PixelArt } from '../office/art'
import { rooms } from '../office/scene'
import { pause } from '../work/routines'

import { More, told, WordsSheet } from './bot-sheets'
import { renameBot, setInstructions, useBotPage } from './bots'

import type { BotPage as Bot } from './bots'
import type { LucideIcon } from '../../kit/icon'

const BANNER = 190
const quiet = (icon: LucideIcon) => <Icon of={icon} className="text-secondary" />

export function BotPage({ id }: { id: string }) {
  const { status, bot, refetch } = useBotPage(id)
  const [sheet, setSheet] = useState<'more' | 'name' | 'instructions' | null>(null)
  const words = copy().bot

  return (
    <>
      <Page
        title={bot?.name ?? ''}
        refresh={refetch}
        right={
          bot?.canEdit && (
            <IconButton icon={Ellipsis} label={words.more} onPress={() => setSheet('more')} />
          )
        }
      >
        <Ready status={status} onRetry={() => void refetch()}>
          {bot ? (
            <About bot={bot} onInstructions={() => setSheet('instructions')} />
          ) : (
            <Empty>{words.gone}</Empty>
          )}
        </Ready>
      </Page>
      {bot && <More bot={bot} open={sheet === 'more'} onChoose={setSheet} />}
      {bot && (
        <WordsSheet
          key={`name-${bot.name}`}
          open={sheet === 'name'}
          title={words.rename}
          start={bot.name}
          max={120}
          onClose={() => setSheet(null)}
          onSave={(name) => told(renameBot(bot.id, name))}
        />
      )}
      {bot && (
        <WordsSheet
          key={`instructions-${bot.instructions ?? ''}`}
          open={sheet === 'instructions'}
          title={words.instructions}
          about={words.instructionsAbout(bot.name)}
          start={bot.instructions ?? ''}
          max={8000}
          long
          onClose={() => setSheet(null)}
          onSave={(text) => told(setInstructions(bot.id, text), words.instructionsSaved)}
        />
      )}
    </>
  )
}

function About({ bot, onInstructions }: { bot: Bot; onInstructions: () => void }) {
  const router = useRouter()
  const { width } = useWindowDimensions()
  const rows = useConversations().data ?? []
  const { id, name, face, state, computer, screen, goals, routines } = bot
  const words = copy().bot
  const office = copy().office

  return (
    <>
      <View style={{ height: BANNER }} className="items-center justify-end overflow-hidden">
        <View className="absolute inset-0">
          <PixelArt
            parts={rooms[computer?.kind ?? 'cloud']}
            width={width}
            height={BANNER}
            grid={[100, 100]}
            moving={false}
          />
        </View>
        <Sprite
          avatar={face.avatar}
          size={160}
          state={computer?.awake === false ? 'still' : state === 'working' ? 'working' : 'idle'}
          dark={computer?.awake === false}
        />
      </View>
      <View className="px-5 pt-5">
        <T accessibilityRole="header" className="text-[27px] font-semibold tracking-[-0.4px]">
          {name}
        </T>
        <T className="mt-0.5 text-secondary">
          {computer?.awake === false ? words.asleep(computer.name) : words.state[state]}
        </T>
        <View className="mt-5 flex-row gap-2.5">
          <BigButton
            icon={MessageCircle}
            className="flex-1"
            onPress={() => router.push(`/chat/${chatWith(id, rows)}`)}
          >
            {words.chat}
          </BigButton>
          {screen && (
            <BigButton
              tone="quiet"
              icon={Monitor}
              className="flex-1"
              onPress={() =>
                router.push({ pathname: '/remote', params: { session: screen.sessionId } })
              }
            >
              {copy().remote.title}
            </BigButton>
          )}
        </View>
      </View>
      <Heading>{words.duties}</Heading>
      {goals.map((goal) => (
        <Row
          key={goal.id}
          lead={quiet(Target)}
          title={goal.title}
          note={copy().work.goal[goal.state]}
          noteClass={goal.state === 'blocked' ? 'text-status-attention' : 'text-tertiary'}
          onPress={() => router.navigate({ pathname: '/work', params: { view: 'goals' } })}
        />
      ))}
      {routines.map((routine) => (
        <Duty key={routine.id} {...routine} />
      ))}
      {!goals.length && !routines.length && (
        <T className="px-5 py-2 text-secondary">{words.noDuties(name)}</T>
      )}
      <Heading>{words.how}</Heading>
      {computer && (
        <Row
          lead={quiet(Monitor)}
          title={computer.name}
          note={computer.awake ? words.worksHere : office.power.off}
          onPress={() => router.push('/account/computers')}
        />
      )}
      {bot.runtime && (
        <Row
          lead={<ProviderIcon of={bot.runtime.provider} size={22} />}
          title={bot.runtime.name}
          note={bot.model ?? words.usualModel}
        />
      )}
      {(bot.canEdit || bot.instructions) && (
        <Row
          lead={quiet(NotebookPen)}
          title={words.instructions}
          note={bot.instructions || words.noInstructions}
          onPress={bot.canEdit ? onInstructions : undefined}
        />
      )}
      <Row
        lead={quiet(Brain)}
        title={words.memory}
        note={words.memoryAbout}
        onPress={() => router.push('/account/memory')}
      />
    </>
  )
}

/** A Routine with its switch. The switch waits for the server before it stays. */
function Duty({ id, title, on, canManage }: Bot['routines'][number]) {
  const [next, setNext] = useState<boolean | null>(null)
  const words = copy().work

  return (
    <Row
      lead={quiet(CalendarClock)}
      title={title}
      note={on ? undefined : words.paused}
      end={
        canManage ? (
          <Switch
            label={title}
            on={next ?? on}
            disabled={next !== null}
            onChange={(to) => {
              setNext(to)
              void told(pause(id, !to)).then(() => setNext(null))
            }}
          />
        ) : null
      }
    />
  )
}
