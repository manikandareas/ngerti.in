// Upcoming routines followed by today’s runs.
import { useIsFocused, useRouter } from 'expo-router'
import { Pause, Play } from 'lucide-react-native'
import { useState } from 'react'
import { RefreshControl, ScrollView, View } from 'react-native'

import { useConversations, useDevices } from '../../api/hooks'
import { copy } from '../../copy'
import { clock } from '../../copy/time'
import { Face } from '../../kit/face'
import { haptics } from '../../kit/haptics'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { usePull } from '../../kit/pull'
import { Heading, Row } from '../../kit/rows'
import { snack } from '../../kit/snack'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { SwipeRow } from '../../kit/swipe-row'
import { T } from '../../kit/text'
import { chatWith } from '../chat/bots'
import { deviceOf } from '../office/rooms'
import { useWake } from '../office/use-wake'
import { newTask } from '../talk/new-task'

import { pause, runNow, useToday } from './routines'

import type { ComingRun, PastRun } from './timeline'

const isPast = (run: PastRun | ComingRun): run is PastRun => 'state' in run

async function change(run: PastRun | ComingRun, off: boolean) {
  const words = copy().work

  if (await pause(run.routineId, off, run.scope)) {
    haptics.warning()
    snack.show({ text: words.failed })

    return
  }
  haptics.success()
  snack.show({
    text: off ? words.pausedOne(run.title) : words.resumedOne(run.title),
    undo: () => void change(run, !off),
  })
}

export function Today() {
  const router = useRouter()
  const { clear } = useInsets()

  const { past, coming, status, refresh: refetch } = useToday(true)
  const pull = usePull(refetch)
  const rows = useConversations({ enabled: useIsFocused() }).data ?? []
  const words = copy().work

  if (status === 'loading') return <LoadingRows rows={5} />
  if (status === 'failed') return <Failed onRetry={() => void refetch()} />
  const stop = (run: PastRun | ComingRun) => (
    <Stop
      key={`${run.routineId}-${isPast(run) ? 'past' : 'coming'}`}
      run={run}
      onOpen={run.chat ? () => router.push(`/chat/${chatWith(run.chat ?? '', rows)}`) : undefined}
    />
  )

  return (
    <ScrollView
      refreshControl={<RefreshControl {...pull} />}
      contentContainerStyle={{ paddingTop: 16, paddingBottom: clear }}
    >
      <Row
        title={copy().mobile.routineAdd}
        onPress={() => newTask.routine(copy().mobile.routinePrompt)}
      />
      {coming.some((r) => r.checkIn) && (
        <T className="px-5 py-2 text-[14px] text-secondary">{copy().mobile.checkHelp}</T>
      )}
      {coming.length > 0 && <Heading>{copy().mobile.routines}</Heading>}
      {coming.map(stop)}
      {past.length > 0 && <Heading>{words.views.today}</Heading>}
      {past.map(stop)}
      {!coming.length && <Empty>{past.length ? words.nothingMore : words.nothing}</Empty>}
    </ScrollView>
  )
}

// Room for "12:00 PM" on a phone with a twelve-hour clock.
const TIME = /[ap]m$/i.test(clock(0)) ? 'w-[70px]' : 'w-[50px]'

const Time = ({ className, children }: { className: string; children: string }) => (
  <T
    numberOfLines={1}
    maxFontSizeMultiplier={1.3}
    className={`${TIME} text-[15px] tabular-nums ${className}`}
  >
    {children}
  </T>
)

function Stop({ run, onOpen }: { run: PastRun | ComingRun; onOpen?: () => void }) {
  const words = copy().work
  const past = isPast(run)
  const paused = !past && run.paused
  const wrong = past && (run.state === 'failed' || run.state === 'missed')
  const state = past
    ? run.state === 'failed'
      ? words.why[run.code ?? 'failed']
      : words.ran[run.state]
    : paused
      ? words.paused
      : run.bot?.name
  const note = [state, !past && run.checkIn && copy().mobile.checkIn, !past && run.schedule]
    .filter(Boolean)
    .join(' · ')
  const time = run.at === undefined || (!past && run.schedule) ? '' : clock(run.at)
  const row = (
    <View className={paused ? 'opacity-50' : ''}>
      <Row
        lead={
          <>
            <Face of={run.bot?.face ?? { avatar: run.routineId }} size={38} />
          </>
        }
        lines={3}
        title={run.title}
        note={note}
        noteClass={wrong ? 'text-status-danger' : 'text-tertiary'}
        end={time ? <Time className="text-secondary">{time}</Time> : null}
        label={[time, run.title, run.bot?.name, note === run.bot?.name ? undefined : note]
          .filter(Boolean)
          .join(', ')}
        onPress={onOpen}
      />
    </View>
  )

  if (!run.canManage) return row

  return (
    <>
      <SwipeRow
        action={paused ? words.resume : words.pause}
        icon={paused ? Play : Pause}
        onAction={() => void change(run, !paused)}
      >
        {row}
      </SwipeRow>
      {wrong && <Again run={run} />}
    </>
  )
}

/** Runs it once more, and first wakes the computer when that is what stopped it. */
function Again({ run }: { run: PastRun }) {
  const words = copy().work
  const { waking, wake } = useWake()
  const devices = useDevices().data
  const bot = useConversations({ enabled: useIsFocused() }).data?.find(
    ({ sessionId }) => sessionId === run.bot?.id,
  )
  const device = devices?.find(({ deviceId }) => deviceId === deviceOf(bot?.runtimeId))
  const [busy, setBusy] = useState(false)
  const asleep = device?.box?.state === 'paused'

  async function again() {
    setBusy(true)
    // A computer that stays off has already said so itself.
    if (!asleep || (await wake({ id: device.deviceId, name: device.label }))) {
      const failed = await runNow(run.routineId, run.scope)

      haptics[failed ? 'warning' : 'success']()
      snack.show({ text: failed ? words.failed : words.started(run.title) })
    }
    setBusy(false)
  }

  return (
    <Press
      disabled={busy}
      onPress={() => void again()}
      className="mb-2 ml-[70px] min-h-11 justify-center self-start rounded-full bg-surface-sunken px-4 disabled:opacity-40"
    >
      <T className="text-[15px] font-medium">
        {device && waking.has(device.deviceId)
          ? copy().office.waking
          : asleep
            ? words.wakeAgain
            : copy().common.retry}
      </T>
    </Press>
  )
}
